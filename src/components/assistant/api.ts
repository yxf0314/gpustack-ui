import { request } from '@umijs/max';
import { isAxiosError } from 'axios';

export type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export type ChatContext = { path: string; model_id?: number };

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

export type AssistantAction = {
  type: string;
  title: string;
  description: string;
  payload: ModelCreate;
};

export type AssistantReply = {
  message: string;
  actions: AssistantAction[];
  sources: { name: string; summary: string }[];
};

export const getAssistantConfig = (signal: AbortSignal) =>
  request<{ enabled: boolean; model: string | null }>('/assistant/config', {
    signal,
    skipErrorHandler: true
  });

export const sendAssistantChat = (
  messages: ChatMessage[],
  context: ChatContext
) =>
  request<AssistantReply>('/assistant/chat', {
    method: 'POST',
    data: { messages, context },
    skipErrorHandler: true
  });

export const deployAssistantModel = (payload: ModelCreate) =>
  request<{ id: number }>('/models', {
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
    return fallback;
  }
  const data = error.response?.data;
  const detail =
    typeof data?.detail === 'string' ? data.detail : data?.detail?.[0]?.msg;
  return detail || data?.message || fallback;
};
