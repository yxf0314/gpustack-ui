import { request } from '@umijs/max';
import type { ModelAction } from './api';
import type { DeploymentScope } from './deployment-observation';

type ModelDetail = DeploymentScope & {
  name: string;
  replicas: number;
  ready_replicas: number;
  updated_at?: string;
  [key: string]: unknown;
};

const modelPath = (id: number) => `/models/${id}`;
const requestOptions = { skipErrorHandler: true };
export class StaleModelAction extends Error {}

type ModelActionResult = DeploymentScope & {
  updated_at?: string;
  status?: number;
};

export async function applyModelAction(
  action: ModelAction
): Promise<ModelActionResult> {
  const path = modelPath(action.model_id);
  const current = await request<ModelDetail>(path, requestOptions);
  if (
    current.name !== action.model_name ||
    (action.resume_replicas && current.replicas !== 0)
  )
    throw new StaleModelAction();
  const { type } = action;
  if (type === 'restart_model') {
    return restartSavedModel(action.model_id);
  }
  if (type === 'delete_model') {
    return request(path, {
      ...requestOptions,
      method: 'DELETE',
      getResponse: true
    });
  }
  if (type === 'rollback_model') {
    const result = await request<{ items: { revision: number }[] }>(
      `${path}/revisions`,
      { ...requestOptions, params: { perPage: 1 } }
    );
    if (
      action.revision == null ||
      result.items[0]?.revision !== action.current_revision
    )
      throw new StaleModelAction();
    return request<ModelDetail>(`${path}/rollback`, {
      ...requestOptions,
      method: 'POST',
      data: { target_revision: action.revision }
    });
  }

  const keys =
    type === 'scale_model' ? ['replicas'] : ['description', 'backend_version'];
  const patch =
    action.patch ??
    Object.fromEntries(
      keys
        .filter((key) => Object.hasOwn(action.after, key))
        .map((key) => [key, action.after[key]])
    );
  if (
    !Object.keys(patch).length ||
    (action.patch
      ? current.updated_at !== action.expected_updated_at
      : Object.keys(patch).some(
          (key) => (current[key] ?? null) !== (action.before[key] ?? null)
        ))
  )
    throw new StaleModelAction();
  const identityFields = [
    'name',
    'source',
    'huggingface_repo_id',
    'huggingface_filename',
    'model_scope_model_id',
    'model_scope_file_path',
    'ollama_library_model_name',
    'local_path'
  ];
  const identity = Object.fromEntries(
    identityFields.map((key) => [key, current[key]])
  );
  return request<ModelDetail>(path, {
    ...requestOptions,
    method: 'PUT',
    data: { ...identity, ...patch },
    ...(action.expected_updated_at && {
      headers: { 'X-GPUStack-Expected-Updated-At': action.expected_updated_at }
    })
  });
}

export function resumeSavedModel(
  action: ModelAction,
  saved?: { updated_at?: string }
) {
  const expected = saved ? saved.updated_at : action.expected_updated_at;
  if (!action.resume_replicas || !expected) throw new StaleModelAction();
  return applyModelAction({
    ...action,
    type: 'scale_model',
    patch: { replicas: action.resume_replicas },
    expected_updated_at: expected
  });
}

export function restartSavedModel(id: number) {
  return request<DeploymentScope>(`${modelPath(id)}/restart`, {
    ...requestOptions,
    method: 'POST'
  });
}
