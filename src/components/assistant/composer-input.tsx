import { OverlayScroller } from '@gpustack/core-ui';
import { useIntl } from '@umijs/max';
import { Button, Flex, Input, Popover, Tag, Typography } from 'antd';
import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEventHandler,
  type ComponentRef,
  type KeyboardEvent,
  type Ref,
  type RefObject
} from 'react';
import {
  getAssistantMentions,
  type AssistantMention,
  type AssistantMentions
} from './api';

export const attachmentCommands = ['image', 'file', 'link'] as const;
export type AttachmentCommand = (typeof attachmentCommands)[number];
export const MAX_MENTIONS = 3;

export type ComposerMenu = { open: (prefill: string) => void };

export const mentionKey = ({
  kind,
  id
}: Pick<AssistantMention, 'kind' | 'id'>) => kind + '-' + id;

const searchTerms: Record<AttachmentCommand, string> = {
  image: 'upload screenshot picture 图片 截图',
  file: 'attach text logs documents upload txt markdown json yaml csv 文件 文本 日志',
  link: 'web page website reference address url 网页 链接 引用'
};

function slashToken(value: string, caret: number) {
  const match = /(?:^|\s)\/([^\s/]*)$/.exec(value.slice(0, caret));
  if (!match) return;
  return { start: caret - match[1].length - 1, end: caret, query: match[1] };
}

type MenuOption = {
  key: string;
  label: string;
  description?: string;
  badge?: string;
  action: () => void;
};

type MentionResult = {
  query: string;
  data?: AssistantMentions;
  loading?: boolean;
};

export default function ComposerInput({
  value,
  drawerWidth,
  inputRef,
  menuRef,
  sending,
  mentions,
  onChange,
  onPaste,
  onCommand,
  onSelectMention,
  onSend
}: {
  value: string;
  drawerWidth: number;
  inputRef: RefObject<ComponentRef<typeof Input.TextArea>>;
  menuRef: Ref<ComposerMenu>;
  sending: boolean;
  mentions: AssistantMention[];
  onChange: (value: string) => void;
  onPaste: ClipboardEventHandler<HTMLTextAreaElement>;
  onCommand: (command: AttachmentCommand) => void;
  onSelectMention: (mention: AssistantMention) => void;
  onSend: () => void;
}) {
  const intl = useIntl();
  const t = (id: string) => intl.formatMessage({ id: 'assistant.' + id });
  const optionsId = useId();
  const [focused, setFocused] = useState(false);
  const [caret, setCaret] = useState(value.length);
  const [dismissed, setDismissed] = useState<{
    value: string;
    caret: number;
  }>();
  const [active, setActive] = useState(0);
  const [result, setResult] = useState<MentionResult>();
  const requestRef = useRef<{
    query: string;
    controller: AbortController;
    timer?: ReturnType<typeof setTimeout>;
  }>();
  const cache = useRef(
    new Map<string, { data: AssistantMentions; expires: number }>()
  );
  const pendingCaret = useRef<number>();
  const token = slashToken(value, caret);
  const query = token?.query.toLowerCase() ?? '';
  const open =
    focused &&
    !!token &&
    (dismissed?.value !== value || dismissed.caret !== caret);
  const data = result?.query === query ? result.data : undefined;
  const loading = result?.query === query && result.loading;

  function cancelRequest() {
    const request = requestRef.current;
    if (!request) return;
    clearTimeout(request.timer);
    request.controller.abort();
    requestRef.current = undefined;
  }

  useEffect(() => {
    if (!open) cancelRequest();
  }, [open]);
  useEffect(() => cancelRequest, []);

  function loadMentions(nextQuery: string) {
    if (requestRef.current?.query === nextQuery) return;
    cancelRequest();
    const cached = cache.current.get(nextQuery);
    if (cached && cached.expires > Date.now()) {
      setResult({ query: nextQuery, data: cached.data });
      return;
    }
    if (mentions.length >= MAX_MENTIONS || nextQuery.length > 80) {
      setResult({ query: nextQuery });
      return;
    }
    setResult({ query: nextQuery, loading: true });
    const controller = new AbortController();
    const request: NonNullable<typeof requestRef.current> = {
      query: nextQuery,
      controller
    };
    requestRef.current = request;
    const fetchMentions = async () => {
      try {
        const data = await getAssistantMentions(nextQuery, controller.signal);
        if (controller.signal.aborted) return;
        if (cache.current.size >= 12) {
          const oldest = cache.current.keys().next().value;
          if (oldest !== undefined) cache.current.delete(oldest);
        }
        cache.current.set(nextQuery, { data, expires: Date.now() + 30_000 });
        setResult({ query: nextQuery, data });
      } catch {
        if (!controller.signal.aborted) setResult({ query: nextQuery });
      } finally {
        if (requestRef.current === request) requestRef.current = undefined;
      }
    };
    if (nextQuery) request.timer = setTimeout(fetchMentions, 150);
    else void fetchMentions();
  }

  function updateCaret(nextValue: string, selectionStart: number | null) {
    const nextCaret = selectionStart ?? nextValue.length;
    setCaret(nextCaret);
    const nextToken = slashToken(nextValue, nextCaret);
    if (!nextToken) cancelRequest();
    else if (dismissed?.value !== nextValue || dismissed.caret !== nextCaret)
      loadMentions(nextToken.query.toLowerCase());
  }

  useLayoutEffect(() => {
    if (pendingCaret.current === undefined) return;
    const area = inputRef.current?.resizableTextArea?.textArea;
    area?.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = undefined;
  }, [inputRef, value]);

  useImperativeHandle(menuRef, () => ({
    open(prefill) {
      const text = value.trim() ? value : prefill;
      const nextValue =
        slashToken(text, text.length)?.query === ''
          ? text
          : text + (/\s$/.test(text) ? '/' : ' /');
      const nextCaret = nextValue.length;
      inputRef.current?.focus();
      setFocused(true);
      setDismissed(undefined);
      setActive(0);
      if (nextValue === value) {
        inputRef.current?.resizableTextArea?.textArea?.setSelectionRange(
          nextCaret,
          nextCaret
        );
      } else {
        pendingCaret.current = nextCaret;
        onChange(nextValue);
      }
      setCaret(nextCaret);
      loadMentions('');
    }
  }));

  const entity = (
    kind: AssistantMention['kind'],
    { id, name }: Pick<AssistantMention, 'id' | 'name'>,
    description?: string,
    badge?: string
  ): MenuOption[] => {
    const mention = { kind, id, name };
    const key = mentionKey(mention);
    if (
      mentions.length >= MAX_MENTIONS ||
      mentions.some((selected) => mentionKey(selected) === key)
    )
      return [];
    return [
      {
        key,
        label: name,
        description,
        badge,
        action: () => onSelectMention(mention)
      }
    ];
  };

  const hasPrefix = attachmentCommands.some((command) =>
    command.startsWith(query)
  );
  const groups = [
    {
      title: t('mention.deployments'),
      options: (data?.deployments ?? []).flatMap((row) =>
        entity(
          'deployment',
          row,
          [
            row.state,
            row.ready_replicas != null && row.replicas != null
              ? row.ready_replicas + '/' + row.replicas
              : undefined
          ]
            .filter(Boolean)
            .join(' · ')
        )
      )
    },
    {
      title: t('mention.workers'),
      options: (data?.workers ?? []).flatMap((row) =>
        entity('worker', row, row.gpu_summary ?? row.state ?? undefined)
      )
    },
    {
      title: t('mention.catalog'),
      options: (data?.catalog ?? []).flatMap((row) =>
        entity(
          'catalog',
          row,
          [
            row.size != null ? row.size + (row.size_unit ?? 'B') : undefined,
            ...row.capabilities.slice(0, 3)
          ]
            .filter(Boolean)
            .join(' · '),
          row.fits_cluster === true ? t('mention.fits') : undefined
        )
      )
    },
    {
      title: t('command.attachments'),
      options: attachmentCommands.flatMap((command): MenuOption[] => {
        const label = t('command.' + command);
        const description = t('command.' + command + 'Hint');
        const searchable = [command, label, description, searchTerms[command]]
          .join(' ')
          .toLowerCase();
        const matches = hasPrefix
          ? command.startsWith(query)
          : searchable.includes(query);
        return matches
          ? [
              {
                key: command,
                label,
                description,
                action: () => onCommand(command)
              }
            ]
          : [];
      })
    }
  ];
  const options = groups.flatMap((group) => group.options);
  const activeIndex = active < options.length ? active : 0;

  function choose(option: MenuOption) {
    if (!token) return;
    const nextValue = value.slice(0, token.start) + value.slice(token.end);
    pendingCaret.current = token.start;
    setCaret(token.start);
    setDismissed({ value: nextValue, caret: token.start });
    setActive(0);
    cancelRequest();
    onChange(nextValue);
    option.action();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (open && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setDismissed({ value, caret });
      cancelRequest();
      return;
    }
    if (
      open &&
      options.length &&
      (event.key === 'ArrowDown' || event.key === 'ArrowUp')
    ) {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const next = (activeIndex + options.length + direction) % options.length;
      setActive(next);
      document
        .getElementById(optionsId + '-' + options[next].key)
        ?.scrollIntoView?.({ block: 'nearest' });
      return;
    }
    if (event.key !== 'Enter' || event.shiftKey) return;
    if (open && options[activeIndex]) {
      event.preventDefault();
      choose(options[activeIndex]);
    } else if (open && loading) {
      event.preventDefault();
    } else if (!sending) {
      event.preventDefault();
      onSend();
    }
  }

  return (
    <Popover
      placement="topLeft"
      trigger={[]}
      open={open}
      arrow={false}
      destroyOnHidden
      content={
        <OverlayScroller
          maxHeight="min(340px, 42vh)"
          style={{
            padding: 0,
            width:
              'min(380px, calc(' + drawerWidth + 'px - 4 * var(--ant-padding)))'
          }}
        >
          <Flex
            id={optionsId}
            role="listbox"
            aria-label={t('command.menu')}
            vertical
            gap="small"
          >
            {loading && (
              <Typography.Text type="secondary">
                {t('mention.loading')}
              </Typography.Text>
            )}
            {mentions.length >= MAX_MENTIONS && (
              <Typography.Text type="secondary">
                {t('mention.limit')}
              </Typography.Text>
            )}
            {!loading && !options.length && mentions.length < MAX_MENTIONS && (
              <Typography.Text type="secondary">
                {t('command.noMatches')}
              </Typography.Text>
            )}
            {groups.map(
              ({ title, options: group }) =>
                !!group.length && (
                  <Flex key={title} role="group" aria-label={title} vertical>
                    <Typography.Text type="secondary">{title}</Typography.Text>
                    {group.map((option) => {
                      const index = options.indexOf(option);
                      return (
                        <Button
                          key={option.key}
                          id={optionsId + '-' + option.key}
                          color={index === activeIndex ? 'primary' : 'default'}
                          variant={index === activeIndex ? 'filled' : 'text'}
                          role="option"
                          aria-selected={index === activeIndex}
                          tabIndex={-1}
                          onMouseDown={(event) => event.preventDefault()}
                          onMouseEnter={() => setActive(index)}
                          onClick={() => choose(option)}
                          style={{
                            height: 'auto',
                            minHeight: 'var(--ant-control-height)',
                            whiteSpace: 'normal',
                            textAlign: 'start',
                            justifyContent: 'start'
                          }}
                        >
                          <Flex vertical gap={2} align="start">
                            <span>
                              {option.label}{' '}
                              {option.badge && (
                                <Tag color="success">{option.badge}</Tag>
                              )}
                            </span>
                            {option.description && (
                              <Typography.Text type="secondary">
                                {option.description}
                              </Typography.Text>
                            )}
                          </Flex>
                        </Button>
                      );
                    })}
                  </Flex>
                )
            )}
          </Flex>
        </OverlayScroller>
      }
    >
      <Input.TextArea
        ref={inputRef}
        autoSize={{ minRows: 2, maxRows: 6 }}
        aria-label={t('prompt')}
        aria-autocomplete="list"
        aria-controls={open ? optionsId : undefined}
        aria-activedescendant={
          open && options[activeIndex]
            ? optionsId + '-' + options[activeIndex].key
            : undefined
        }
        placeholder={t('command.placeholder')}
        value={value}
        onChange={(event) => {
          setDismissed(undefined);
          setActive(0);
          updateCaret(event.target.value, event.target.selectionStart);
          onChange(event.target.value);
        }}
        onFocus={(event) => {
          setFocused(true);
          updateCaret(
            event.currentTarget.value,
            event.currentTarget.selectionStart
          );
        }}
        onBlur={() => {
          setFocused(false);
          setDismissed(undefined);
          cancelRequest();
        }}
        onSelect={(event) =>
          updateCaret(
            event.currentTarget.value,
            event.currentTarget.selectionStart
          )
        }
        onPaste={onPaste}
        onKeyDown={handleKeyDown}
      />
    </Popover>
  );
}
