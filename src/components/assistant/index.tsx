import FullMarkdown from '@/components/full-markdown';
import UploadImg from '@/pages/playground/components/upload-img';
import { RobotOutlined, SendOutlined, StopOutlined } from '@ant-design/icons';
import { CopyButton, GSDrawer, useBodyScroll } from '@gpustack/core-ui';
import { useAccess, useIntl } from '@umijs/max';
import {
  Alert,
  Button,
  Flex,
  FloatButton,
  Image,
  Input,
  Spin,
  Tag,
  Typography
} from 'antd';
import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_CONTEXT_MESSAGES,
  MAX_IMAGES,
  MAX_IMAGE_URL_LENGTH,
  assistantModelKey,
  getAssistantConfig,
  getRequestError,
  sendAssistantChat,
  type AssistantModel,
  type AssistantReply,
  type ChatMessage,
  type OperationReceipt,
  type ToolRounds
} from './api';
import DeployModelCard from './deploy-model-card';
import type { DeploymentTarget } from './deployment-observation';
import ModelActionCard from './model-action-card';
import { useAssistantPageContext } from './page-context';
import { useAssistantModel } from './use-assistant-model';

type ChatEntry = ChatMessage &
  Partial<Pick<AssistantReply, 'actions' | 'sources' | 'notice'>> & {
    contextLabel?: string;
    inProgress?: boolean;
    steps?: { type: 'text' | 'tool'; data: string }[];
  };

const imageType = /^data:image\/(png|jpeg|webp|gif);base64,/;
const imageAccept = 'image/png,image/jpeg,image/webp,image/gif';
const deploymentTools = [
  'evaluate_deployment',
  'propose_deployment',
  'propose_model_change'
];

export default function Assistant() {
  const { selection, scope, rounds, contextMessages } = useAssistantModel();
  return (
    <AssistantDrawer
      key={JSON.stringify([scope, selection && assistantModelKey(selection)])}
      selection={selection}
      rounds={rounds}
      contextMessages={contextMessages}
    />
  );
}

function AssistantDrawer({
  selection,
  rounds,
  contextMessages = DEFAULT_CONTEXT_MESSAGES
}: {
  selection?: AssistantModel;
  rounds: ToolRounds;
  contextMessages?: number;
}) {
  const intl = useIntl();
  const t = (id: string) => intl.formatMessage({ id: `assistant.${id}` });
  const { context, clearExcerpt } = useAssistantPageContext();
  const contextKey = JSON.stringify(context);
  const contextLabel =
    context.name ?? (context.resource_id ? `#${context.resource_id}` : '');
  const { canSeeOrgAdmin } = useAccess();
  const { saveScrollHeight, restoreScrollHeight } = useBodyScroll();
  const [config, setConfig] = useState<{
    enabled: boolean;
    model: string | null;
  }>();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [excludedContext, setExcludedContext] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [toolStatus, setToolStatus] = useState('');
  const lastDeployment = useRef<DeploymentTarget | undefined>(undefined);
  const activeRequest = useRef<AbortController | undefined>(undefined);
  const chatBodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selection) return;
    const controller = new AbortController();
    getAssistantConfig(controller.signal)
      .then((config) => {
        if (!controller.signal.aborted) setConfig(config);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [selection]);
  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => {
    const body = chatBodyRef.current;
    if (body && open) body.scrollTop = body.scrollHeight;
  }, [entries, error, open, sending]);

  const handleOpen = () => {
    saveScrollHeight();
    setOpen(true);
  };
  const handleClose = () => {
    setOpen(false);
    restoreScrollHeight();
  };
  const stop = () => {
    activeRequest.current?.abort();
    activeRequest.current = undefined;
    setSending(false);
    setToolStatus('');
  };

  const addImages = (newImages: { dataUrl: string }[]) => {
    if (
      newImages.some(
        ({ dataUrl }) =>
          !imageType.test(dataUrl) || dataUrl.length > MAX_IMAGE_URL_LENGTH
      ) ||
      images.length + newImages.length > MAX_IMAGES
    ) {
      setError(t('images.invalid'));
      return;
    }
    setImages((previous) => [
      ...previous,
      ...newImages.map(({ dataUrl }) => dataUrl)
    ]);
    setError('');
  };

  const handleSend = async () => {
    const content = input.trim();
    if ((!content && !images.length) || activeRequest.current) return;
    const { excerpt, captured_at, restart, ...pageContext } = context;
    const hasContext = excludedContext !== contextKey;
    const entry: ChatEntry = {
      role: 'user',
      content,
      ...(excludedContext !== contextKey && contextLabel && { contextLabel }),
      ...(images.length && { images }),
      ...(hasContext &&
        excerpt &&
        context.resource_id &&
        context.resource === 'instance' && {
          evidence: {
            instance_id: context.resource_id,
            excerpt,
            captured_at: captured_at ?? new Date().toISOString(),
            container: context.selected,
            restart
          }
        })
    };
    const messages = [...entries, entry]
      .filter((message) => !message.inProgress)
      .slice(-contextMessages)
      .map(({ role, content, images, evidence, receipt }) => ({
        role,
        content,
        ...(images?.length && { images }),
        ...(evidence && { evidence }),
        ...(receipt && {
          receipt: {
            model_id: receipt.model_id,
            operation: receipt.operation,
            state: receipt.state
          }
        })
      }));
    if (
      messages.reduce(
        (sum, message) =>
          sum +
          (message.images ?? []).reduce(
            (length, image) => length + image.length,
            0
          ),
        0
      ) >
      MAX_IMAGES * MAX_IMAGE_URL_LENGTH
    ) {
      setError(t('images.historyLimit'));
      return;
    }

    const controller = new AbortController();
    activeRequest.current = controller;
    setSending(true);
    setEntries((previous) => [...previous, entry]);
    setInput('');
    setImages([]);
    setError('');
    setToolStatus('');
    // This placeholder is updated in place, even if an earlier card reports
    // a model state while the assistant is streaming.
    let partial: ChatEntry | undefined;
    try {
      const reply = await sendAssistantChat(
        messages,
        {
          ...(excludedContext === contextKey
            ? { path: context.path, title: context.title }
            : pageContext),
          ...(lastDeployment.current && {
            deployment_id: lastDeployment.current.id
          })
        },
        selection,
        rounds,
        contextMessages,
        controller.signal,
        (event) => {
          if (controller.signal.aborted) return;
          setToolStatus(event.type === 'tool' ? event.data : '');
          const old = partial;
          const steps = [...(old?.steps ?? [])];
          const last = steps.at(-1);
          if (event.type === 'text' && last?.type === 'text') {
            steps[steps.length - 1] = {
              type: 'text',
              data: last.data + event.data
            };
          } else {
            steps.push(event);
          }
          const next: ChatEntry = {
            role: 'assistant',
            content:
              (old?.content ?? '') + (event.type === 'text' ? event.data : ''),
            inProgress: true,
            steps
          };
          partial = next;
          setEntries((previous) =>
            old
              ? previous.map((item) => (item === old ? next : item))
              : [...previous, next]
          );
        }
      );
      if (controller.signal.aborted) return;
      if (context.excerpt) clearExcerpt();
      const complete: ChatEntry = {
        role: 'assistant',
        content:
          reply.actions.length && !reply.message.trim()
            ? t('confirmationRequired')
            : reply.message,
        actions: reply.actions,
        sources: reply.sources,
        notice: reply.notice,
        steps: (partial?.steps ?? []).filter(
          (step) =>
            step.type === 'tool' || step.data.trim() !== reply.message.trim()
        )
      };
      const old = partial;
      setEntries((previous) =>
        old
          ? previous.map((item) => (item === old ? complete : item))
          : [...previous, complete]
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      if (!partial) {
        setEntries((previous) => previous.filter((item) => item !== entry));
        setInput(content);
        setImages(images);
      } else if (entry.evidence) {
        clearExcerpt();
      }
      setError(getRequestError(error, t('chat.error')));
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = undefined;
        setSending(false);
        setToolStatus('');
      }
    }
  };

  const receipt = (content: string, receipt?: OperationReceipt) =>
    setEntries((previous) => [
      ...previous,
      { role: 'assistant', content, receipt }
    ]);

  if (!selection && !config?.enabled) return null;
  const model = selection?.model ?? config?.model;
  return (
    <>
      <FloatButton
        type="primary"
        icon={<RobotOutlined />}
        tooltip={t('title')}
        aria-label={t('title')}
        onClick={handleOpen}
      />
      <GSDrawer
        open={open}
        size={720}
        title={
          <Flex align="baseline" wrap gap="small">
            <span>{t('title')}</span>
            {model && (
              <Typography.Text type="secondary">{model}</Typography.Text>
            )}
            <Button
              size="small"
              disabled={!entries.length}
              onClick={() => {
                stop();
                lastDeployment.current = undefined;
                setEntries([]);
                setError('');
              }}
            >
              {t('clear')}
            </Button>
          </Flex>
        }
        onClose={handleClose}
        styles={{
          wrapper: { maxWidth: '100vw' },
          body: { paddingInline: 'var(--ant-padding-lg)', overflowY: 'auto' }
        }}
        footer={
          <Flex vertical gap="small">
            {contextLabel && excludedContext !== contextKey && (
              <Flex wrap gap="small">
                <Tag
                  closable
                  onClose={() => {
                    setExcludedContext(contextKey);
                    if (context.excerpt) clearExcerpt();
                  }}
                >
                  {contextLabel}
                  {context.tab && ` · ${context.tab}`}
                  {context.selected && ` · ${context.selected}`}
                </Tag>
                {context.excerpt && (
                  <Typography.Text type="secondary">
                    {t('excerpt')}
                  </Typography.Text>
                )}
              </Flex>
            )}
            {!!images.length && (
              <Flex wrap gap="small">
                {images.map((image, index) => (
                  <Flex key={index} vertical align="center">
                    <Image
                      src={image}
                      width={64}
                      height={64}
                      alt={t('images.attachment')}
                      style={{ objectFit: 'cover' }}
                    />
                    <Button
                      size="small"
                      type="text"
                      onClick={() =>
                        setImages((previous) =>
                          previous.filter((_, position) => position !== index)
                        )
                      }
                    >
                      {t('images.remove')}
                    </Button>
                  </Flex>
                ))}
              </Flex>
            )}
            <Flex align="end" gap="small">
              <UploadImg
                accept={imageAccept}
                title={t('images.upload')}
                disabled={sending}
                handleUpdateImgList={addImages}
              />
              <Input.TextArea
                autoSize={{ minRows: 2, maxRows: 6 }}
                aria-label={t('prompt')}
                placeholder={t('prompt')}
                value={input}
                disabled={sending}
                onChange={(event) => setInput(event.target.value)}
                onPaste={(event) => {
                  const files = Array.from(event.clipboardData.files).filter(
                    (file) => file.type.startsWith('image/')
                  );
                  if (!files.length) return;
                  event.preventDefault();
                  Promise.all(
                    files.map(
                      (file) =>
                        new Promise<{ dataUrl: string }>((resolve, reject) => {
                          const reader = new FileReader();
                          reader.onload = () =>
                            resolve({ dataUrl: String(reader.result) });
                          reader.onerror = reject;
                          reader.readAsDataURL(file);
                        })
                    )
                  ).then(addImages, () => setError(t('images.invalid')));
                }}
                onPressEnter={(event) => {
                  if (event.shiftKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  void handleSend();
                }}
              />
              {sending ? (
                <Button icon={<StopOutlined />} onClick={stop}>
                  {t('stop')}
                </Button>
              ) : (
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  disabled={!input.trim() && !images.length}
                  onClick={handleSend}
                >
                  {t('send')}
                </Button>
              )}
            </Flex>
          </Flex>
        }
      >
        <Flex
          vertical
          gap="middle"
          ref={chatBodyRef}
          style={{ height: '100%', overflowY: 'auto' }}
        >
          {!entries.length && (
            <Typography.Text type="secondary">{t('welcome')}</Typography.Text>
          )}
          {entries.map((entry, index) => (
            <Flex
              key={index}
              vertical
              gap="small"
              align={entry.role === 'user' ? 'end' : 'stretch'}
              style={{ minWidth: 0, overflowWrap: 'anywhere' }}
            >
              {entry.contextLabel && <Tag>{entry.contextLabel}</Tag>}
              {entry.content &&
                (entry.role === 'user' ? (
                  <Typography.Text
                    style={{
                      whiteSpace: 'pre-wrap',
                      padding: 8,
                      maxWidth: '90%',
                      background: 'var(--ant-color-primary-bg)',
                      borderRadius: 'var(--ant-border-radius-lg)'
                    }}
                  >
                    {entry.content}
                  </Typography.Text>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <FullMarkdown content={entry.content} />
                    <CopyButton text={entry.content} size="small" type="text" />
                  </div>
                ))}
              {!!entry.steps?.length && (
                <details>
                  <summary>{t('executionSteps')}</summary>
                  <Flex vertical gap="small">
                    {entry.steps.map((step, index) =>
                      step.type === 'tool' ? (
                        <Typography.Text key={index} code>
                          {step.data}
                        </Typography.Text>
                      ) : !entry.inProgress ? (
                        <FullMarkdown key={index} content={step.data} />
                      ) : null
                    )}
                  </Flex>
                </details>
              )}
              {entry.evidence && (
                <details>
                  <summary>
                    {t('historicalLog')} · #{entry.evidence.instance_id} ·{' '}
                    {entry.evidence.captured_at}
                  </summary>
                  <Typography.Text style={{ whiteSpace: 'pre-wrap' }}>
                    {entry.evidence.excerpt}
                  </Typography.Text>
                </details>
              )}
              {!!entry.images?.length && (
                <Flex wrap gap="small">
                  {entry.images.map((image, index) => (
                    <Image
                      key={index}
                      src={image}
                      width={100}
                      alt={t('images.attachment')}
                    />
                  ))}
                </Flex>
              )}
              {entry.notice && (
                <Alert
                  type="warning"
                  title={t(`notice.${entry.notice}`)}
                  showIcon
                />
              )}
              {!!entry.sources?.length && (
                <Flex vertical gap="small">
                  <Typography.Text strong>{t('sources')}</Typography.Text>
                  {entry.sources.map((source, index) => (
                    <Typography.Text key={index} type="secondary">
                      {source.name} · {source.summary}
                    </Typography.Text>
                  ))}
                </Flex>
              )}
              {entry.actions?.map((action, index) =>
                action.type === 'deploy_model' ? (
                  <DeployModelCard
                    key={index}
                    action={action}
                    entryMessage={entry.content}
                    canDeploy={canSeeOrgAdmin}
                    onNavigate={handleClose}
                    onReceipt={receipt}
                    active={open}
                    onCreated={(target) => {
                      lastDeployment.current = target;
                    }}
                  />
                ) : (
                  [
                    'update_model',
                    'scale_model',
                    'restart_model',
                    'delete_model',
                    'rollback_model'
                  ].includes(action.type) && (
                    <ModelActionCard
                      key={index}
                      action={action}
                      canDeploy={canSeeOrgAdmin}
                      onNavigate={handleClose}
                      onReceipt={receipt}
                      active={open}
                    />
                  )
                )
              )}
            </Flex>
          ))}
          {sending && (
            <Flex align="center" gap="small" role="status">
              <Spin size="small" />
              <Typography.Text type="secondary">
                {t(
                  deploymentTools.includes(toolStatus)
                    ? 'checkingDeployment'
                    : toolStatus
                      ? 'readingData'
                      : 'waiting'
                )}
              </Typography.Text>
            </Flex>
          )}
          {error && <Alert type="error" title={error} showIcon />}
        </Flex>
      </GSDrawer>
    </>
  );
}
