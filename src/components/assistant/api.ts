import { GPUSTACK_API_BASE_URL } from '@/config/settings';
import { request } from '@umijs/max';
import { isAxiosError } from 'axios';

type DeploymentModel = {
  source: 'deployment';
  model_id: number;
  model: string;
};
type ProviderModel = { source: 'provider'; provider_id: number; model: string };

export type AssistantModel = DeploymentModel | ProviderModel;

export type AssistantModels = {
  deployments: DeploymentModel[];
  providers: { id: number; name: string; models: string[] }[];
};

export function pickDefaultAssistantModel({
  deployments,
  providers
}: AssistantModels): AssistantModel | undefined {
  if (deployments[0]) return deployments[0];
  const provider = providers.find(({ models }) => models.length > 0);
  if (provider)
    return {
      source: 'provider',
      provider_id: provider.id,
      model: provider.models[0]
    };
}

export const assistantModelKey = (selection: AssistantModel) =>
  selection.source === 'deployment'
    ? JSON.stringify([selection.source, selection.model_id, selection.model])
    : JSON.stringify([
        selection.source,
        selection.provider_id,
        selection.model
      ]);

export function isAssistantModelAvailable(
  selection: AssistantModel,
  models: AssistantModels
): boolean {
  if (selection.source === 'deployment') {
    return models.deployments.some(
      ({ model_id, model }) =>
        model_id === selection.model_id && model === selection.model
    );
  }
  return models.providers.some(
    ({ id, models }) =>
      id === selection.provider_id && models.includes(selection.model)
  );
}

export type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
  images?: string[];
  evidence?: LogEvidence;
  receipt?: OperationReceipt;
};

export type OperationReceipt = {
  configuration_fingerprint?: string;
  restarting_since?: string | null;
  model_id: number;
  operation: string;
  state: string;
};

export type LogEvidence = {
  instance_id: number;
  excerpt: string;
  captured_at: string;
  container?: string;
  restart?: string;
};

export type ChatContext = {
  path: string;
  title?: string;
  model_id?: number;
  resource?: 'model' | 'instance' | 'worker' | 'benchmark' | 'playground';
  resource_id?: number;
  name?: string;
  tab?: string;
  selected?: string;
  excerpt?: string;
  deployment_id?: number;
};

export type AssistantMention = {
  kind: 'deployment' | 'worker' | 'catalog';
  id: number;
  name: string;
};

type MentionIdentity = Pick<AssistantMention, 'id' | 'name'>;

export type AssistantMentions = {
  deployments: (MentionIdentity & {
    state?: string | null;
    ready_replicas?: number | null;
    replicas?: number | null;
  })[];
  workers: (MentionIdentity & {
    state?: string | null;
    cluster_id?: number | null;
    gpu_summary?: string | null;
  })[];
  catalog: (MentionIdentity & {
    size?: number | null;
    size_unit?: string | null;
    categories: string[];
    capabilities: string[];
    fits_cluster?: boolean | null;
  })[];
};

export const DEFAULT_CONTEXT_MESSAGES = 10;
export const MAX_CONTEXT_MESSAGES = 100;
export const DEFAULT_TOOL_ROUNDS = 30;
export const MAX_TOOL_ROUNDS = 50;
export type ToolRounds = number;

export const isToolRounds = (value: unknown): value is ToolRounds =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 1 &&
  value <= MAX_TOOL_ROUNDS;
export const MAX_IMAGE_URL_LENGTH = 2_800_000;
export const MAX_IMAGES = 4;
export const MAX_MESSAGE_LENGTH = 12_000;

// The card reads these summary fields and submits the full ModelCreate payload.
type ModelCreate = {
  name: string;
  cluster_id?: number | null;
  backend?: string | null;
  backend_version?: string | null;
  backend_parameters?: string[] | null;
  replicas?: number;
  huggingface_repo_id?: string | null;
  model_scope_model_id?: string | null;
  ollama_library_model_name?: string | null;
  local_path?: string | null;
  [key: string]: unknown;
};

export type DeployAction = {
  type: 'deploy_model';
  title: string;
  description: string;
  payload: ModelCreate;
  evaluation_error?: string | null;
  usage_checks?: string[];
};

export type ModelAction = {
  type:
    | 'update_model'
    | 'scale_model'
    | 'restart_model'
    | 'delete_model'
    | 'rollback_model';
  model_id: number;
  model_name: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  revision?: number | null;
  current_revision?: number | null;
  changed_fields: string[];
  usage_checks?: string[];
  patch?: Record<string, unknown> | null;
  expected_updated_at?: string | null;
  can_restart?: boolean;
  resume_replicas?: number | null;
  parameter_changes?:
    | {
        role?: string | null;
        flag: string;
        before: string[];
        after: string[];
      }[]
    | null;
};

export type BenchmarkAction = {
  type: 'create_benchmark';
  title: string;
  description: string;
  model_id: number;
  model_name: string;
  payload: {
    name: string;
    cluster_id?: number | null;
    model_id?: number | null;
    model_name?: string | null;
    model_instance_name?: string | null;
    target_mode?: string | null;
    profile?: string | null;
    dataset_name?: string | null;
    dataset_input_tokens?: number | null;
    dataset_output_tokens?: number | null;
    request_rate?: number | null;
    total_requests?: number | null;
    description?: string | null;
    [key: string]: unknown;
  };
};

export type AssistantAction = DeployAction | ModelAction | BenchmarkAction;

export type AssistantMode = 'auto' | 'deploy' | 'optimize' | 'troubleshoot';

export type AssistantChoiceOption = {
  label: string;
  description?: string | null;
  prompt: string;
};

export type AssistantChoice = {
  title: string;
  options: AssistantChoiceOption[];
};

export type AssistantQuestionOption = {
  label: string;
  description?: string | null;
  recommended?: boolean;
};

export type AssistantQuestion = {
  id: string;
  question: string;
  options: AssistantQuestionOption[];
  multi_select?: boolean;
  allow_other?: boolean;
};

export type AssistantReply = {
  message: string;
  actions: AssistantAction[];
  notice?:
    | 'tool_budget'
    | 'truncated'
    | 'protocol_error'
    | 'upstream_error'
    | null;
  sources: { name: string; summary: string }[];
  choices?: AssistantChoice[];
  questions?: AssistantQuestion[];
};

export type AssistantToolResult = {
  name: string;
  ok: boolean;
  error?: string;
  retryable?: boolean;
};

export type AssistantStreamEvent =
  | { type: 'text' | 'tool'; data: string }
  | { type: 'tool_result'; data: AssistantToolResult };

export const getAssistantModels = (signal: AbortSignal) =>
  request<AssistantModels>('/assistant/models', {
    signal,
    skipErrorHandler: true
  });

export const getAssistantMentions = (q: string, signal: AbortSignal) =>
  request<AssistantMentions>('/assistant/mentions', {
    params: { q },
    signal,
    skipErrorHandler: true
  });

export const testAssistantModel = (
  selection: AssistantModel,
  signal?: AbortSignal
) =>
  request<void>('/assistant/test', {
    method: 'POST',
    signal,
    data: selection,
    skipErrorHandler: true
  });

export const sendAssistantChat = async (
  messages: ChatMessage[],
  context: ChatContext,
  selection: AssistantModel,
  rounds: ToolRounds,
  contextMessages: number,
  signal: AbortSignal,
  onEvent: (event: AssistantStreamEvent) => void,
  mode: AssistantMode = 'auto',
  locale?: string,
  mentions?: AssistantMention[]
): Promise<AssistantReply> => {
  const response = await fetch(
    `/${GPUSTACK_API_BASE_URL}/assistant/chat/stream`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream'
      },
      signal,
      body: JSON.stringify({
        messages,
        context,
        max_tool_rounds: rounds,
        context_messages: contextMessages,
        selection,
        mode,
        locale,
        ...(mentions?.length && {
          mentions: mentions.map(({ kind, id, name }) => ({
            kind,
            id,
            name: Array.from(name).slice(0, 160).join('')
          }))
        })
      })
    }
  );
  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => undefined);
    throw new Error(
      data?.message ??
        (typeof data?.detail === 'string'
          ? data.detail
          : `HTTP ${response.status}`)
    );
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const frames = pending.split('\n\n');
      pending = frames.pop() ?? '';
      for (const frame of frames) {
        if (!frame.startsWith('data: ')) continue;
        const event = JSON.parse(frame.slice(6));
        if (event.type === 'done') return event.data;
        if (event.type === 'error') {
          throw new Error(typeof event.data === 'string' ? event.data : '');
        }
        if (
          event.type === 'text' ||
          event.type === 'tool' ||
          event.type === 'tool_result'
        ) {
          onEvent(event);
        }
      }
    }
    throw new Error();
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
};

export const deployAssistantModel = (payload: ModelCreate) =>
  request<{ id: number } & import('./deployment-observation').DeploymentScope>(
    '/models',
    {
      method: 'POST',
      data: payload,
      skipErrorHandler: true
    }
  );

export const createAssistantBenchmark = (payload: BenchmarkAction['payload']) =>
  request<{ id: number; name: string }>('/benchmarks', {
    method: 'POST',
    data: payload,
    skipErrorHandler: true
  });

export const getRequestError = (error: unknown, fallback: string) => {
  if (
    !isAxiosError<{ message?: string; detail?: string | { msg: string }[] }>(
      error
    )
  ) {
    return error instanceof Error && error.message ? error.message : fallback;
  }
  const data = error.response?.data;
  const detail =
    typeof data?.detail === 'string' ? data.detail : data?.detail?.[0]?.msg;
  return detail || data?.message || fallback;
};
