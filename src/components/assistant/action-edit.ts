import { evaluationsModelSpec } from '@/pages/llmodels/apis';
import { modelTenantKey } from '@/pages/llmodels/model-changes';
import isEqual from 'lodash/isEqual';
import type { ModelAction } from './api';
import { readModelActionTarget, StaleModelAction } from './model-action';

type Config = Record<string, unknown>;
type Rule = (value: unknown) => boolean;

const isConfig = (value: unknown): value is Config =>
  value != null && typeof value === 'object' && !Array.isArray(value);

const nullable =
  (validate: Rule): Rule =>
  (value) =>
    value === null || validate(value);
const string: Rule = (value) => typeof value === 'string';
const boolean: Rule = (value) => typeof value === 'boolean';
const positiveNumber: Rule = (value) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;
const integer: Rule = (value) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const percent: Rule = (value) =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 100;
const stringList: Rule = (value) => Array.isArray(value) && value.every(string);
const shape =
  (rules: Record<string, Rule>): Rule =>
  (value) =>
    isConfig(value) &&
    Object.entries(value).every(
      ([key, item]) => Object.hasOwn(rules, key) && rules[key](item)
    );

const mask = '••••••';
const sensitiveKey =
  /^(env|password|token|auth_token|api_key|secret|secret_key|access_key|credentials)$/i;
const sensitiveEnv =
  /(?:^|_)(?:password|token|secret|api_key|access_key|credentials)(?:_|$)/i;
const secretFlags =
  /(?:^|\s)--(?:api[-_]key|hf[-_]token|auth[-_]token|access[-_]token|token|password|secret)(?:[=\s]|$)/i;

function secretValues(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(secretValues);
  if (!isConfig(value)) return [];
  return Object.entries(value).flatMap(([key, item]) => {
    if (!sensitiveKey.test(key)) return secretValues(item);
    const values =
      key === 'env' && isConfig(item)
        ? Object.entries(item)
            .filter(([name]) => sensitiveEnv.test(name))
            .map(([, secret]) => secret)
        : isConfig(item)
          ? Object.values(item)
          : [item];
    return values.filter(
      (secret): secret is string =>
        typeof secret === 'string' && secret.length > 0 && secret !== mask
    );
  });
}

function redactText(text: string, secrets: string[]) {
  return secrets.reduce(
    (result, secret) => result.replaceAll(secret, mask),
    text
  );
}

export function redactActionConfig<T>(config: T): T {
  return JSON.parse(
    JSON.stringify(config, (key, item) => {
      if (item == null) return item;
      if (key === 'env' && isConfig(item)) {
        return Object.fromEntries(
          Object.keys(item).map((name) => [name, mask])
        );
      }
      if (sensitiveKey.test(key) || key === 'run_command') return mask;
      // Backend arguments are serialized as strings and may hold a credential
      // inline or as the next row. Keep the original list outside the editor.
      if (
        key === 'backend_parameters' &&
        Array.isArray(item) &&
        item.some(
          (parameter) =>
            typeof parameter === 'string' && secretFlags.test(parameter)
        )
      ) {
        return [mask];
      }
      return item;
    })
  );
}

const selectionRules: Record<string, Rule> = {
  backend_version: nullable(string),
  backend_parameters: nullable(
    (value) =>
      Array.isArray(value) &&
      value.every(
        (entry) => typeof entry === 'string' && !secretFlags.test(entry)
      )
  ),
  worker_selector: nullable(
    (value) => isConfig(value) && Object.values(value).every(string)
  ),
  gpu_selector: nullable(
    shape({
      gpu_ids: nullable(stringList),
      gpus_per_replica: nullable(integer)
    })
  ),
  gpu_type_selector: nullable(
    shape({
      type: string,
      accelerator_sliced_memory_percentage: nullable(percent),
      accelerator_sliced_cores_percentage: nullable(percent),
      accelerator_partitioned_profile: nullable(string)
    })
  )
};

const modelRules: Record<string, Rule> = {
  ...selectionRules,
  description: nullable(string),
  placement_strategy: (value) => value === 'spread' || value === 'binpack',
  cpu_offloading: nullable(boolean),
  distributed_inference_across_workers: nullable(boolean)
};

const roleRules: Record<string, Rule> = {
  ...selectionRules,
  replicas: integer,
  resources: nullable(
    shape({
      cpu: nullable(positiveNumber),
      memory: nullable(integer)
    })
  )
};

const deployConfigFields = [
  ...Object.keys(modelRules),
  'backend',
  'replicas',
  'huggingface_filename',
  'model_scope_file_path',
  'env',
  'roles',
  'disaggregation',
  'gather',
  'extended_kv_cache',
  'speculative_config',
  'scaling_schedule'
];

function pick(source: Config, keys: string[]) {
  return Object.fromEntries(
    keys
      .filter((key) => Object.hasOwn(source, key))
      .map((key) => [key, source[key]])
  );
}

export function deployEditableConfig(payload: Config) {
  return pick(payload, deployConfigFields);
}

export class ActionEditError extends Error {
  constructor(
    readonly key: string,
    readonly field?: string
  ) {
    super(key);
  }
}

function validateChanges(
  original: Config,
  shown: Config,
  candidate: Config,
  rules: Record<string, Rule>,
  prefix = '',
  roleChange?: (value: unknown) => unknown
): Config {
  const result = { ...original };
  for (const key of new Set([
    ...Object.keys(shown),
    ...Object.keys(candidate)
  ])) {
    if (isEqual(shown[key], candidate[key])) continue;
    const field = prefix + key;
    if (!Object.hasOwn(shown, key) || !Object.hasOwn(candidate, key)) {
      throw new ActionEditError('editLockedField', field);
    }
    if (key === 'roles' && roleChange) {
      result[key] = roleChange(candidate[key]);
      continue;
    }
    if (!Object.hasOwn(rules, key) || !isEqual(shown[key], original[key])) {
      throw new ActionEditError('editLockedField', field);
    }
    if (
      !rules[key](candidate[key]) ||
      JSON.stringify(candidate[key]).includes(mask)
    ) {
      throw new ActionEditError('editInvalidField', field);
    }
    result[key] = candidate[key];
  }
  return result;
}

function validatedRoles(original: unknown, shown: unknown, candidate: unknown) {
  if (
    !Array.isArray(original) ||
    !Array.isArray(shown) ||
    !Array.isArray(candidate) ||
    candidate.length !== original.length
  ) {
    throw new ActionEditError('editLockedField', 'roles');
  }
  return candidate.map((value, index) => {
    const role = original[index];
    if (
      !isConfig(value) ||
      !isConfig(role) ||
      value.name !== shown[index]?.name
    ) {
      throw new ActionEditError('editLockedField', 'roles');
    }
    const rules =
      role.name === 'router'
        ? {
            backend_parameters: roleRules.backend_parameters,
            resources: roleRules.resources,
            worker_selector: roleRules.worker_selector
          }
        : { ...roleRules, resources: () => false };
    return validateChanges(
      role,
      shown[index],
      value,
      rules,
      'roles.' + role.name + '.'
    );
  });
}

export function parseActionConfig(
  original: Config,
  text: string,
  deployment: boolean
) {
  let candidate: unknown;
  try {
    candidate = JSON.parse(text);
  } catch {
    throw new ActionEditError('editInvalidJson');
  }
  if (!isConfig(candidate)) throw new ActionEditError('editInvalidJson');
  const shown = redactActionConfig(original);
  const hasRoles = Array.isArray(original.roles) && original.roles.length > 0;
  const rules =
    deployment && !hasRoles && !original.scaling_schedule
      ? { ...modelRules, replicas: integer }
      : modelRules;
  return validateChanges(original, shown, candidate, rules, '', (roles) =>
    validatedRoles(original.roles, shown.roles, roles)
  );
}

export function editedModelAction(
  action: ModelAction,
  patch: Config
): ModelAction {
  if (isEqual(patch, action.patch)) return action;
  const safe = redactActionConfig(patch);
  const delta = Object.fromEntries(
    Object.entries(patch).filter(
      ([key, value]) =>
        // Only drop a proposed field if the operator explicitly restored its
        // readable before value. The server may have masked the actual old value.
        isEqual(value, action.patch?.[key]) ||
        !isEqual(value, safe[key]) ||
        !isEqual(value, action.before[key])
    )
  );
  if (!Object.keys(delta).length && !action.resume_replicas) {
    throw new ActionEditError('editNoChange');
  }
  const after = redactActionConfig(delta);
  if (action.resume_replicas != null) after.replicas = action.resume_replicas;
  return {
    ...action,
    patch: delta,
    after,
    changed_fields: Object.keys(after),
    parameter_changes: null
  };
}

// ModelSpec takes source and runtime configuration. Cluster and replacement
// belong to the evaluation request, and row metadata must not go on the spec.
const modelSpecFields = [
  ...deployConfigFields,
  'name',
  'source',
  'huggingface_repo_id',
  'model_scope_model_id',
  'ollama_library_model_name',
  'local_path',
  'meta',
  'categories',
  'image_name',
  'run_command',
  'native_anthropic_api',
  'restart_on_error',
  'distributable',
  'lora_list',
  'generic_proxy'
];

export async function evaluateActionConfig(
  config: Config,
  signal: AbortSignal,
  replacementModelId?: number
) {
  if (
    typeof config.cluster_id !== 'number' ||
    !Number.isSafeInteger(config.cluster_id) ||
    config.cluster_id <= 0 ||
    typeof config.source !== 'string'
  ) {
    throw new ActionEditError('editCheckFailed');
  }
  const result = await evaluationsModelSpec(
    {
      cluster_id: config.cluster_id,
      model_specs: [
        { ...pick(config, modelSpecFields), source: config.source }
      ],
      ...(replacementModelId != null && {
        replacement_model_id: replacementModelId
      })
    },
    { signal, skipErrorHandler: true }
  );

  const evaluation = result.results[0];
  if (evaluation?.compatible === true && !evaluation.error) return;

  const detail = evaluation?.error
    ? ''
    : [
        ...(evaluation?.compatibility_messages ?? []),
        ...(evaluation?.scheduling_messages ?? [])
      ]
        .filter((message) => typeof message === 'string')
        .join(' ');
  throw new ActionEditError(
    'editCheckFailed',
    redactText(detail, secretValues(config))
  );
}

export async function evaluateModelAction(
  action: ModelAction,
  signal: AbortSignal,
  tenant: string
) {
  const current = await readModelActionTarget(action, tenant, signal);
  if (
    !action.expected_updated_at ||
    current.updated_at !== action.expected_updated_at ||
    modelTenantKey() !== tenant
  ) {
    throw new StaleModelAction();
  }
  if (
    Object.keys(action.patch ?? {}).every((key) => key === 'description') &&
    action.resume_replicas == null
  )
    return;
  await evaluateActionConfig(
    {
      ...current,
      ...action.patch,
      ...(action.resume_replicas != null && {
        replicas: action.resume_replicas
      })
    },
    signal,
    action.model_id
  );
}
