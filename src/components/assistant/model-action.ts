import { queryModelDetail, restartModel } from '@/pages/llmodels/apis';
import { modelTenantKey } from '@/pages/llmodels/model-changes';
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

export type SavedModelVersion = DeploymentScope & {
  updated_at?: string;
};

type ModelActionResult = SavedModelVersion & {
  status?: number;
};

export async function readModelActionTarget(
  action: Pick<ModelAction, 'model_id' | 'model_name' | 'resume_replicas'>,
  tenant: string,
  signal?: AbortSignal
) {
  if (tenant !== modelTenantKey()) throw new StaleModelAction();
  const current = await request<ModelDetail>(modelPath(action.model_id), {
    ...requestOptions,
    ...(signal && { signal })
  });
  if (
    tenant !== modelTenantKey() ||
    current.name !== action.model_name ||
    current.deleted_at != null ||
    (action.resume_replicas && current.replicas !== 0)
  )
    throw new StaleModelAction();
  return current;
}

export async function applyModelAction(
  action: ModelAction,
  tenant = modelTenantKey()
): Promise<ModelActionResult> {
  const path = modelPath(action.model_id);
  const current = await readModelActionTarget(action, tenant);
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
      tenant !== modelTenantKey() ||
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
  saved?: { updated_at?: string },
  tenant = modelTenantKey()
) {
  const expected = saved ? saved.updated_at : action.expected_updated_at;
  if (!action.resume_replicas || !expected) throw new StaleModelAction();
  return applyModelAction(
    {
      ...action,
      type: 'scale_model',
      patch: { replicas: action.resume_replicas },
      expected_updated_at: expected
    },
    tenant
  );
}

export async function retrySavedModelRestart(
  action: Pick<ModelAction, 'model_id' | 'model_name'>,
  saved: SavedModelVersion,
  tenant: string
): Promise<DeploymentScope> {
  if (!saved.updated_at || modelTenantKey() !== tenant)
    throw new StaleModelAction();
  const current = await request<ModelDetail>(
    modelPath(action.model_id),
    requestOptions
  );
  // A previous request may have been accepted even if its response was lost.
  if (
    modelTenantKey() !== tenant ||
    current.name !== action.model_name ||
    current.replicas <= 0 ||
    current.deleted_at != null ||
    current.updated_at !== saved.updated_at ||
    current.restarting_since != null ||
    (saved.configuration_fingerprint != null &&
      current.configuration_fingerprint !== saved.configuration_fingerprint)
  )
    throw new StaleModelAction();
  return restartSavedModel(action.model_id, saved.configuration_fingerprint);
}

export async function restartSavedModel(
  id: number,
  savedFingerprint?: string
): Promise<DeploymentScope> {
  await restartModel(id);
  // Keep observing the accepted restart if the detail request fails.
  const model: DeploymentScope | undefined = await queryModelDetail(
    id,
    requestOptions
  ).catch(() => undefined);
  return {
    configuration_fingerprint:
      savedFingerprint ?? model?.configuration_fingerprint,
    restarting_since: model?.restarting_since
  };
}
