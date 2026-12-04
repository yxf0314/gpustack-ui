import {
  assistantContextMessagesAtom,
  assistantModelsAtom,
  assistantToolRoundsAtom
} from '@/atoms/settings';
import { currentOrganizationIdAtom } from '@/atoms/user';
import { useModel } from '@umijs/max';
import { useAtom, useAtomValue } from 'jotai';
import {
  DEFAULT_CONTEXT_MESSAGES,
  DEFAULT_TOOL_ROUNDS,
  MAX_CONTEXT_MESSAGES,
  isToolRounds,
  type AssistantModel,
  type ToolRounds
} from './api';

export function useAssistantModel() {
  const { initialState } = useModel('@@initialState') || {};
  const userId = initialState?.currentUser?.id;
  const orgId = useAtomValue(currentOrganizationIdAtom);
  const [preferences, setPreferences] = useAtom(assistantModelsAtom);
  const [roundPreferences, setRoundPreferences] = useAtom(
    assistantToolRoundsAtom
  );
  const scope = userId == null ? undefined : JSON.stringify([userId, orgId]);

  const save = (selection: AssistantModel) => {
    if (scope) {
      setPreferences((previous) => ({ ...previous, [scope]: selection }));
    }
  };

  const [contextPreferences, setContextPreferences] = useAtom(
    assistantContextMessagesAtom
  );
  const storedRounds = scope ? roundPreferences?.[scope] : undefined;
  const rounds = isToolRounds(storedRounds)
    ? storedRounds
    : DEFAULT_TOOL_ROUNDS;
  const contextMessages = scopedInteger(
    contextPreferences,
    scope,
    MAX_CONTEXT_MESSAGES,
    DEFAULT_CONTEXT_MESSAGES
  );
  const saveRounds = (value: ToolRounds) => {
    if (scope && isToolRounds(value))
      setRoundPreferences((previous) => ({ ...previous, [scope]: value }));
  };
  const saveContextMessages = (value: number) => {
    if (scope)
      setContextPreferences((previous) => ({ ...previous, [scope]: value }));
  };

  return {
    scope,
    selection: scope ? preferences[scope] : undefined,
    save,
    rounds,
    saveRounds,
    contextMessages,
    saveContextMessages
  };
}

function scopedInteger(
  preferences: Record<string, number>,
  scope: string | undefined,
  max: number,
  fallback: number
) {
  const value = scope ? preferences[scope] : undefined;
  return value != null && Number.isInteger(value) && value >= 1 && value <= max
    ? value
    : fallback;
}
