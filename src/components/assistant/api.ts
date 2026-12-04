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

export const assistantModelKey = (selection: AssistantModel) =>
  selection.source === 'deployment'
    ? JSON.stringify([selection.source, selection.model_id, selection.model])
    : JSON.stringify([
        selection.source,
        selection.provider_id,
        selection.model
      ]);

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
  resource?: 'model' | 'instance' | 'worker';
  resource_id?: number;
  name?: string;
  tab?: string;
  selected?: string;
  excerpt?: string;
  deployment_id?: number;
};

export const DEFAULT_CONTEXT_MESSAGES = 10;
export const MAX_CONTEXT_MESSAGES = 100;
export const DEFAULT_TOOL_ROUNDS = 8;
export const MAX_TOOL_ROUNDS = 12;
export type ToolRounds = number;

export const isToolRounds = (value: unknown): value is ToolRounds =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 1 &&
  value <= MAX_TOOL_ROUNDS;
export const MAX_IMAGE_URL_LENGTH = 2_800_000;
export const MAX_IMAGES = 4;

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

export type AssistantAction = DeployAction | ModelAction;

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
};

export const getAssistantConfig = (signal: AbortSignal) =>
  request<{ enabled: boolean; model: string | null }>('/assistant/config', {
    signal,
    skipErrorHandler: true
  });

export const getAssistantModels = (signal: AbortSignal) =>
  request<AssistantModels>('/assistant/models', {
    signal,
    skipErrorHandler: true
  });

export const testAssistantModel = (selection: AssistantModel) =>
  request<void>('/assistant/test', {
    method: 'POST',
    data: selection,
    skipErrorHandler: true
  });

export const sendAssistantChat = async (
  messages: ChatMessage[],
  context: ChatContext,
  selection: AssistantModel | undefined,
  rounds: ToolRounds,
  contextMessages: number,
  signal: AbortSignal,
  onEvent: (event: { type: 'text' | 'tool'; data: string }) => void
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
        selection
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
        if (event.type === 'text' || event.type === 'tool') onEvent(event);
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
