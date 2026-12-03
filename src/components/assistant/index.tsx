import { RobotOutlined, SendOutlined } from '@ant-design/icons';
import { GSDrawer, useBodyScroll } from '@gpustack/core-ui';
import { useAccess, useIntl, useLocation } from '@umijs/max';
import {
  Alert,
  Button,
  Flex,
  FloatButton,
  Input,
  Spin,
  Typography
} from 'antd';
import { useEffect, useRef, useState } from 'react';
import {
  getAssistantConfig,
  getRequestError,
  sendAssistantChat,
  type AssistantReply,
  type ChatMessage
} from './api';
import DeployModelCard, { MODEL_DETAIL_PATH } from './deploy-model-card';

type ChatEntry = ChatMessage &
  Partial<Pick<AssistantReply, 'actions' | 'sources'>>;

export default function Assistant() {
  const intl = useIntl();
  const t = (id: string) => intl.formatMessage({ id: `assistant.${id}` });
  const { pathname, search } = useLocation();
  const { canSeeOrgAdmin } = useAccess();
  const { saveScrollHeight, restoreScrollHeight } = useBodyScroll();
  const [config, setConfig] = useState<{
    enabled: boolean;
    model: string | null;
  }>();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const sendingRef = useRef(false);
  const chatBodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    getAssistantConfig(controller.signal)
      .then((config) => {
        if (!controller.signal.aborted) setConfig(config);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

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

  const handleSend = async () => {
    const content = input.trim();
    if (!content || sendingRef.current) return;
    sendingRef.current = true;
    const nextEntries: ChatEntry[] = [...entries, { role: 'user', content }];
    const messages = nextEntries.map(({ role, content }) => ({
      role,
      content
    }));
    const modelId =
      pathname === MODEL_DETAIL_PATH
        ? Number(new URLSearchParams(search).get('id'))
        : 0;
    setSending(true);
    setEntries(nextEntries);
    setInput('');
    setError('');
    try {
      const reply = await sendAssistantChat(messages, {
        path: pathname,
        model_id:
          Number.isSafeInteger(modelId) && modelId > 0 ? modelId : undefined
      });
      setEntries([
        ...nextEntries,
        {
          role: 'assistant',
          content: reply.message,
          actions: reply.actions,
          sources: reply.sources
        }
      ]);
    } catch (error) {
      setEntries(entries);
      setInput(content);
      setError(getRequestError(error, t('chat.error')));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  if (!config?.enabled) return null;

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
        size={440}
        title={
          <Flex align="baseline" wrap gap="small">
            <span>{t('title')}</span>
            {config.model && (
              <Typography.Text type="secondary">{config.model}</Typography.Text>
            )}
          </Flex>
        }
        onClose={handleClose}
        styles={{
          body: { paddingInline: 'var(--ant-padding-lg)', overflowY: 'auto' }
        }}
        footer={
          <Flex align="end" gap="small">
            <Input.TextArea
              autoSize={{ minRows: 2, maxRows: 5 }}
              aria-label={t('prompt')}
              placeholder={t('prompt')}
              value={input}
              disabled={sending}
              onChange={(event) => setInput(event.target.value)}
              onPressEnter={(event) => {
                if (event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                handleSend();
              }}
            />
            <Button
              type="primary"
              icon={<SendOutlined />}
              disabled={!input.trim()}
              loading={sending}
              onClick={handleSend}
            >
              {t('send')}
            </Button>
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
            >
              {entry.content && (
                <Typography.Text
                  style={{
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                    background:
                      entry.role === 'user'
                        ? 'var(--ant-color-primary-bg)'
                        : 'var(--ant-color-fill-quaternary)',
                    padding: 'var(--ant-padding-xs) var(--ant-padding-sm)',
                    borderRadius: 'var(--ant-border-radius-lg)',
                    maxWidth: entry.role === 'user' ? '90%' : undefined
                  }}
                >
                  {entry.content}
                </Typography.Text>
              )}
              {!!entry.sources?.length && (
                <Flex vertical gap="small">
                  <Typography.Text strong>{t('sources')}</Typography.Text>
                  {entry.sources.map((source, index) => (
                    <Typography.Text
                      key={index}
                      type="secondary"
                      style={{ overflowWrap: 'anywhere' }}
                    >
                      {source.name} · {source.summary}
                    </Typography.Text>
                  ))}
                </Flex>
              )}
              {entry.actions?.map(
                (action, index) =>
                  action.type === 'deploy_model' && (
                    <DeployModelCard
                      key={index}
                      action={action}
                      canDeploy={canSeeOrgAdmin}
                      onNavigate={handleClose}
                    />
                  )
              )}
            </Flex>
          ))}
          {sending && (
            <Flex align="center" gap="small" role="status">
              <Spin size="small" />
              <Typography.Text type="secondary">{t('waiting')}</Typography.Text>
            </Flex>
          )}
          {error && <Alert type="error" title={error} showIcon />}
        </Flex>
      </GSDrawer>
    </>
  );
}
