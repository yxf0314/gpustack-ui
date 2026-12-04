import {
  assistantModelKey,
  getAssistantModels,
  getRequestError,
  MAX_CONTEXT_MESSAGES,
  MAX_TOOL_ROUNDS,
  testAssistantModel,
  type AssistantModel,
  type AssistantModels
} from '@/components/assistant/api';
import { useAssistantModel } from '@/components/assistant/use-assistant-model';
import { BaseSelect } from '@gpustack/core-ui';
import { useIntl } from '@umijs/max';
import { Alert, Button, Flex, InputNumber, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { SettingDivider, SettingRow } from './setting-row';

export default function AssistantSettings() {
  const {
    scope,
    selection,
    save,
    rounds,
    saveRounds,
    contextMessages,
    saveContextMessages
  } = useAssistantModel();
  if (!scope) return null;
  return (
    <>
      <AssistantModelPicker key={scope} saved={selection} onSave={save} />
      <IntegerSetting
        key={`${scope}:rounds`}
        setting="rounds"
        max={MAX_TOOL_ROUNDS}
        saved={rounds}
        onSave={saveRounds}
      />
      <IntegerSetting
        key={`${scope}:messages`}
        setting="contextMessages"
        max={MAX_CONTEXT_MESSAGES}
        saved={contextMessages}
        onSave={saveContextMessages}
      />
    </>
  );
}

function IntegerSetting({
  setting,
  max,
  saved,
  onSave
}: {
  setting: 'rounds' | 'contextMessages';
  max: number;
  saved: number;
  onSave: (value: number) => void;
}) {
  const intl = useIntl();
  const t = (id: string) =>
    intl.formatMessage({ id: `assistant.settings.${id}` });
  const [value, setValue] = useState<number | null>(saved);
  const valid =
    value !== null && Number.isSafeInteger(value) && value >= 1 && value <= max;
  return (
    <>
      <SettingDivider />
      <SettingRow
        title={t(setting)}
        description={t(`${setting}Hint`)}
        extra={
          <Flex gap="small" align="center">
            <InputNumber
              aria-label={t(setting)}
              min={1}
              max={max}
              precision={0}
              value={value}
              onChange={setValue}
            />
            <Button
              disabled={!valid || value === saved}
              onClick={() => {
                if (valid) onSave(value);
              }}
            >
              {t(setting === 'rounds' ? 'saveRounds' : 'saveContextMessages')}
            </Button>
          </Flex>
        }
      />
    </>
  );
}

function AssistantModelPicker({
  saved,
  onSave
}: {
  saved?: AssistantModel;
  onSave: (selection: AssistantModel) => void;
}) {
  const intl = useIntl();
  const t = (id: string) =>
    intl.formatMessage({ id: `assistant.settings.${id}` });
  const [source, setSource] = useState<AssistantModel['source']>(
    saved?.source ?? 'deployment'
  );
  const [selection, setSelection] = useState(saved);
  const [models, setModels] = useState<AssistantModels>();
  const [loadError, setLoadError] = useState(false);
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{
    type: 'success' | 'error';
    title: string;
  }>();

  useEffect(() => {
    const controller = new AbortController();
    getAssistantModels(controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setModels(result);
      },
      () => {
        if (!controller.signal.aborted) setLoadError(true);
      }
    );
    return () => controller.abort();
  }, []);

  const candidates =
    source === 'deployment'
      ? (models?.deployments ?? []).map((model) => ({
          model,
          label: model.model
        }))
      : (models?.providers ?? []).flatMap((provider) =>
          provider.models.map((model) => ({
            model: {
              source: 'provider' as const,
              provider_id: provider.id,
              model
            },
            label: `${provider.name} · ${model}`
          }))
        );
  const selectedKey = selection && assistantModelKey(selection);
  const option = candidates.find(
    (candidate) => assistantModelKey(candidate.model) === selectedKey
  );
  const isSaved = !!saved && assistantModelKey(saved) === selectedKey;

  const handleTest = async () => {
    if (!option) return;
    setTesting(true);
    setStatus(undefined);
    try {
      await testAssistantModel(option.model);
      setStatus({ type: 'success', title: t('testPassed') });
    } catch (error) {
      setStatus({
        type: 'error',
        title: getRequestError(error, t('testFailed'))
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <SettingRow title={t('model')} description={t('description')}>
      <Flex vertical gap="small">
        <BaseSelect
          aria-label={t('source')}
          value={source}
          options={[
            { value: 'deployment', label: t('deployment') },
            { value: 'provider', label: t('provider') }
          ]}
          disabled={testing}
          onChange={(value: AssistantModel['source']) => {
            setSource(value);
            setSelection(value === saved?.source ? saved : undefined);
            setStatus(undefined);
          }}
        />
        <BaseSelect
          aria-label={t('model')}
          value={option && selectedKey}
          placeholder={t('choose')}
          showSearch={{ optionFilterProp: 'label' }}
          disabled={testing || !models || !candidates.length}
          loading={!models && !loadError}
          options={candidates.map(({ label, model }) => ({
            label,
            value: assistantModelKey(model)
          }))}
          onChange={(value: string) => {
            setSelection(
              candidates.find(({ model }) => assistantModelKey(model) === value)
                ?.model
            );
            setStatus(undefined);
          }}
        />
        {source === 'provider' && option && (
          <Typography.Text type="secondary">
            {t('providerHint')}
          </Typography.Text>
        )}
        {loadError && <Alert type="error" title={t('loadFailed')} showIcon />}
        {models && (!candidates.length || (selection && !option)) && (
          <Typography.Text type="secondary">
            {selection
              ? t('unavailable')
              : t(source === 'deployment' ? 'noDeployments' : 'noProviders')}
          </Typography.Text>
        )}
        <Flex gap="small" wrap>
          <Button disabled={!option} loading={testing} onClick={handleTest}>
            {t('test')}
          </Button>
          <Button
            type="primary"
            disabled={!option || testing || isSaved}
            onClick={() => {
              if (!option) return;
              onSave(option.model);
              setStatus({ type: 'success', title: t('saved') });
            }}
          >
            {t('save')}
          </Button>
        </Flex>
        {status && <Alert type={status.type} title={status.title} showIcon />}
      </Flex>
    </SettingRow>
  );
}
