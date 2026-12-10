import {
  assistantContextMessagesAtom,
  assistantModelsAtom,
  assistantToolRoundsAtom
} from '@/atoms/settings';
import { useAtom } from 'jotai';
import { useCallback } from 'react';
import {
  DEFAULT_CONTEXT_MESSAGES,
  DEFAULT_TOOL_ROUNDS,
  MAX_CONTEXT_MESSAGES,
  isToolRounds,
  type AssistantModel,
  type ToolRounds
} from './api';
import { useAssistantScope } from './use-assistant-scope';

export function useAssistantModel() {
  const scope = useAssistantScope();
  const [preferences, setPreferences] = useAtom(assistantModelsAtom);
  const [roundPreferences, setRoundPreferences] = useAtom(
    assistantToolRoundsAtom
  );

  const save = useCallback(
    (selection: AssistantModel, onlyIfUnset = false) => {
      if (scope) {
        // A default request may finish before a manual save has re-rendered the drawer.
        setPreferences((previous) =>
          onlyIfUnset && previous[scope]
            ? previous
            : { ...previous, [scope]: selection }
        );
      }
    },
    [scope, setPreferences]
  );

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
