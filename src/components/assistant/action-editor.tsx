import { userSettingsHelperAtom } from '@/atoms/settings';
import { modelTenantKey } from '@/pages/llmodels/model-changes';
import { JsonEditor } from '@gpustack/core-ui/json-editor';
import { preloadYamlEditor } from '@gpustack/core-ui/yaml-editor';
import { useIntl } from '@umijs/max';
import { Button, Flex, Typography } from 'antd';
import { useAtomValue } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { ActionEditError, redactActionConfig } from './action-edit';
import { ActionCode, ActionDetails, ActionNotice } from './action-summary';
import { StaleModelAction } from './model-action';

type Draft<T> = {
  text: string;
  preview: T;
  candidate?: T;
  state: 'dirty' | 'invalid' | 'checking' | 'checked' | 'failed';
  error?: ActionEditError;
};

export function useActionEditor<T>({
  initial,
  config,
  parse,
  evaluate,
  enabled,
  initiallyBlocked = false
}: {
  initial: T;
  config: Record<string, unknown>;
  parse: (text: string) => T;
  evaluate: (
    candidate: T,
    signal: AbortSignal,
    tenant: string
  ) => Promise<void>;
  enabled: boolean;
  initiallyBlocked?: boolean;
}) {
  const [{ tenant, proposal }] = useState(() => ({
    tenant: modelTenantKey(),
    proposal: initial
  }));
  const [draft, setDraft] = useState<Draft<T>>();
  const [open, setOpen] = useState(false);
  const latest = useRef<Draft<T>>();
  const request = useRef<AbortController>();
  const currentProposal = proposal === initial && modelTenantKey() === tenant;
  const editable = enabled && currentProposal && !initiallyBlocked;
  const original = JSON.stringify(redactActionConfig(config), null, 2);
  const text = draft?.text ?? original;
  const ready =
    currentProposal &&
    !initiallyBlocked &&
    (!draft || draft.state === 'checked');

  const publish = (next?: Draft<T>) => {
    latest.current = next;
    setDraft(next);
  };
  const invalidate = () => {
    request.current?.abort();
    request.current = undefined;
  };
  useEffect(
    () => () => {
      request.current?.abort();
    },
    [initial, currentProposal]
  );

  const onChange = (value?: string) => {
    if (!editable || modelTenantKey() !== tenant) return;
    const next = value ?? '';
    if (next === (latest.current?.text ?? original)) return;
    invalidate();
    if (next === original) {
      publish();
      return;
    }
    try {
      const candidate = parse(next);
      publish({ text: next, preview: candidate, candidate, state: 'dirty' });
    } catch (error) {
      publish({
        text: next,
        preview: latest.current?.preview ?? initial,
        state: 'invalid',
        error:
          error instanceof ActionEditError
            ? error
            : new ActionEditError('editInvalidJson')
      });
    }
  };

  const check = async () => {
    if (!editable || modelTenantKey() !== tenant || request.current) return;
    const current = latest.current;
    if (!current || current.candidate == null || current.state === 'checked')
      return;
    const candidate = current.candidate;
    const value = current.text;
    const controller = new AbortController();
    request.current = controller;
    publish({ text: value, preview: candidate, candidate, state: 'checking' });
    try {
      await evaluate(candidate, controller.signal, tenant);
      if (
        request.current !== controller ||
        controller.signal.aborted ||
        modelTenantKey() !== tenant
      )
        return;
      publish({ text: value, preview: candidate, candidate, state: 'checked' });
    } catch (error) {
      if (
        request.current !== controller ||
        controller.signal.aborted ||
        modelTenantKey() !== tenant
      )
        return;
      publish({
        text: value,
        preview: candidate,
        candidate,
        state: 'failed',
        error:
          error instanceof StaleModelAction
            ? new ActionEditError('changed')
            : error instanceof ActionEditError
              ? error
              : new ActionEditError('editCheckFailed')
      });
    } finally {
      if (request.current === controller) request.current = undefined;
    }
  };

  const confirmed = () => {
    if (!currentProposal || modelTenantKey() !== tenant || initiallyBlocked)
      return undefined;
    const current = latest.current;
    if (!current) return initial;
    return current.state === 'checked' ? current.candidate : undefined;
  };

  return {
    tenant,
    open,
    setOpen,
    editable,
    text,
    ready,
    onChange,
    check,
    confirmed,
    noDraft: !draft,
    checking: draft?.state === 'checking',
    canCheck:
      editable && (draft?.state === 'dirty' || draft?.state === 'failed'),
    preview: currentProposal ? (draft?.preview ?? initial) : initial,
    error: draft?.error,
    reset: () => {
      invalidate();
      publish();
    }
  };
}

export function ActionConfiguration({
  config,
  editor
}: {
  config: Record<string, unknown>;
  editor?: ReturnType<typeof useActionEditor<unknown>>;
}) {
  const intl = useIntl();
  const { isDarkTheme } = useAtomValue(userSettingsHelperAtom);
  // JsonEditor shares YamlEditor's lazy Monaco chunk. ActionDetails stays
  // collapsed until clicked, so preload the ~2.5 MB chunk when an editable
  // confirmation card mounts while the user reads the proposal summary.
  useEffect(() => {
    if (editor?.editable) {
      preloadYamlEditor();
    }
  }, [editor?.editable]);

  const t = (id: string, field?: string) =>
    intl.formatMessage(
      { id: 'assistant.action.' + id },
      field ? { field } : undefined
    );
  const label = t('rawConfig');
  return (
    <ActionDetails
      title={label}
      open={editor?.open}
      onOpenChange={editor?.setOpen}
    >
      {editor?.editable ? (
        <>
          <Typography.Text type="secondary">{t('editHint')}</Typography.Text>
          <div style={{ width: '100%', minWidth: 0, overflow: 'hidden' }}>
            <JsonEditor
              value={editor.text}
              onChange={editor.onChange}
              isDarkTheme={isDarkTheme}
              height="14rem"
              options={{
                ariaLabel: label,
                wordWrap: 'on',
                fixedOverflowWidgets: true
              }}
            />
          </div>
          {editor.error ? (
            <ActionNotice
              type="error"
              title={t(editor.error.key, editor.error.field)}
              description={
                editor.error.key === 'editCheckFailed'
                  ? editor.error.field
                  : undefined
              }
            />
          ) : !editor.noDraft && !editor.checking ? (
            <Typography.Text type="secondary" role="status">
              {t(editor.ready ? 'editChecked' : 'editRequiresCheck')}
            </Typography.Text>
          ) : null}
          <Flex wrap gap="small" justify="end">
            {!editor.noDraft && (
              <Button size="large" onClick={editor.reset}>
                {t('resetEdited')}
              </Button>
            )}
            <Button
              size="large"
              type="primary"
              loading={editor.checking}
              disabled={!editor.canCheck && !editor.checking}
              onClick={editor.check}
            >
              {t('checkEdited')}
            </Button>
          </Flex>
        </>
      ) : (
        <ActionCode label={label}>
          {JSON.stringify(redactActionConfig(config), null, 2)}
        </ActionCode>
      )}
    </ActionDetails>
  );
}
