import FullMarkdown from '@/components/full-markdown';
import UploadImg from '@/pages/playground/components/upload-img';
import {
  CloseOutlined,
  DownOutlined,
  PaperClipOutlined,
  PlusOutlined,
  SendOutlined,
  SettingOutlined,
  StopOutlined
} from '@ant-design/icons';
import {
  CopyButton,
  GSDrawer,
  OverlayScroller,
  useOverlayScroller
} from '@gpustack/core-ui';
import { useAccess, useIntl, useLocation, useNavigate } from '@umijs/max';
import {
  Alert,
  Button,
  Card,
  Dropdown,
  Flex,
  Image,
  Input,
  Spin,
  Tag,
  Tooltip,
  Typography
} from 'antd';
import { Resizable } from 're-resizable';
import {
  Suspense,
  lazy,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef
} from 'react';
import { createPortal } from 'react-dom';
import {
  DEFAULT_CONTEXT_MESSAGES,
  MAX_IMAGES,
  MAX_IMAGE_URL_LENGTH,
  getAssistantModels,
  getRequestError,
  isAssistantModelAvailable,
  pickDefaultAssistantModel,
  sendAssistantChat,
  type AssistantMention,
  type AssistantMode,
  type AssistantModel,
  type AssistantReply,
  type AssistantStreamEvent,
  type ChatContext,
  type ChatMessage,
  type OperationReceipt,
  type ToolRounds
} from './api';
import AssistantIcon from './assistant-icon';
import AssistantSettings from './assistant-settings';
import AttachmentChip, {
  AttachmentEditor,
  type AttachmentMetadata
} from './attachment-chip';
import BenchmarkActionCard from './benchmark-action-card';
import {
  MAX_DRAFT_REFERENCES,
  exceedsMessageLimit,
  readTextFile,
  serializeReference,
  textFileAccept,
  type DraftReference
} from './composer-attachments';
import ComposerInput, {
  MAX_MENTIONS,
  attachmentCommands,
  mentionKey,
  type AttachmentCommand,
  type ComposerMenu
} from './composer-input';
import ComposerPicker, { type AssistantModelList } from './composer-picker';
import DeployModelCard from './deploy-model-card';
import type { DeploymentTarget } from './deployment-observation';
import {
  DeploymentLogsContext,
  type DeploymentLogTarget
} from './deployment-progress';
import styles from './index.module.less';
import ModelActionCard from './model-action-card';
import { useAssistantPageContext } from './page-context';
import QuestionCard from './question-card';
import ToolActivity, { type ToolStep } from './tool-activity';
import { useAssistantModel } from './use-assistant-model';

type ChatEntry = ChatMessage &
  Partial<
    Pick<
      AssistantReply,
      'actions' | 'sources' | 'notice' | 'choices' | 'questions'
    >
  > & {
    id: number;
    answeredSummary?: string;
    contextLabel?: string;
    mentions?: AssistantMention[];
    inProgress?: boolean;
    stopped?: boolean;
    omitted?: boolean;
    questionSuperseded?: boolean;
    supersededActions?: number[];
    imageAttachments?: ImageAttachment[];
    references?: DraftReference[];
    logMetadata?: AttachmentMetadata;
    logIndex?: number;
    logSource?: string;
    steps?: ToolStep[];
  };

type ImageAttachment = AttachmentMetadata & { index: number; dataUrl: string };

type ChatTurn = {
  entry: ChatEntry;
  context: ChatContext;
  mode: AssistantMode;
  draftText?: string;
  questionEntry?: ChatEntry;
  clearExcerpt?: () => void;
  restoredDraftRevision?: number;
  partial?: ChatEntry;
};

export function updateToolSteps(
  steps: ChatEntry['steps'],
  event: AssistantStreamEvent
): ChatEntry['steps'] {
  if (event.type === 'tool') {
    return [...(steps ?? []), { type: 'tool', data: event.data }];
  }
  if (event.type === 'tool_result') {
    const { name, ok, error, retryable } = event.data;
    const result = {
      type: 'tool' as const,
      data: name,
      ok,
      error,
      ...(retryable && { retryable })
    };
    const next = [...(steps ?? [])];
    const index = next.findLastIndex(
      (step) => step.data === name && step.ok === undefined
    );
    if (index === -1) next.push(result);
    else next[index] = result;
    return next;
  }
  return steps;
}

const imageType = /^data:image\/(png|jpeg|webp|gif);base64,/;
const ViewLogsModal = lazy(
  () => import('@/pages/llmodels/components/view-logs-modal')
);
const assistantDockInset = '--assistant-dock-inset';

function updateDockInset(element: HTMLElement) {
  const { left } = element.getBoundingClientRect();
  const inset = Math.max(0, Math.round(window.innerWidth - left));
  document.documentElement.style.setProperty(assistantDockInset, `${inset}px`);
}

const imageAccept = 'image/png,image/jpeg,image/webp,image/gif';
const quickStartModes: AssistantMode[] = [
  'deploy',
  'optimize',
  'auto',
  'troubleshoot'
];

export default function Assistant({
  actionContainer
}: {
  actionContainer?: HTMLElement | null;
}) {
  const { selection, scope, save, rounds, contextMessages } =
    useAssistantModel();
  if (!scope) return null;
  return (
    <AssistantDrawer
      key={scope}
      actionContainer={actionContainer}
      savedSelection={selection}
      onSelectModel={save}
      rounds={rounds}
      contextMessages={contextMessages}
    />
  );
}

function AssistantDrawer({
  actionContainer,
  savedSelection,
  onSelectModel,
  rounds,
  contextMessages = DEFAULT_CONTEXT_MESSAGES
}: {
  actionContainer?: HTMLElement | null;
  savedSelection?: AssistantModel;
  onSelectModel: (model: AssistantModel, onlyIfUnset?: boolean) => void;
  rounds: ToolRounds;
  contextMessages?: number;
}) {
  const intl = useIntl();
  const { key: routeKey } = useLocation();
  const navigate = useNavigate();
  const t = (id: string) => intl.formatMessage({ id: `assistant.${id}` });
  const { context, clearExcerpt, openRequest } = useAssistantPageContext();
  const contextKey = JSON.stringify(context);
  const contextLabel =
    context.name ?? (context.resource_id ? `#${context.resource_id}` : '');
  const { canSeeOrgAdmin } = useAccess();
  const [open, setOpen] = useState(false);
  const [modelList, setModelList] = useState<AssistantModelList>({
    status: 'loading'
  });
  const models = modelList.status === 'loaded' ? modelList.models : undefined;
  const selection =
    savedSelection &&
    models &&
    isAssistantModelAvailable(savedSelection, models)
      ? savedSelection
      : undefined;
  const unavailableSelection = !!savedSelection && !!models && !selection;
  const modelRequest = useRef<AbortController>();
  const [logTarget, setLogTarget] = useState<DeploymentLogTarget>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [viewport, setViewport] = useState(() =>
    typeof window === 'undefined' ? 0 : window.innerWidth
  );
  const resizableRef = useRef<Resizable>(null);
  const [panelWidth, setPanelWidth] = useState(600);
  const [otherDrawerOpen, setOtherDrawerOpen] = useState(false);
  const visibleOpen = open && !otherDrawerOpen;
  const canPin = viewport >= 1000;
  const docked = visibleOpen && canPin;
  const maxPanelWidth = Math.min(900, Math.floor(viewport * 0.6));
  const dockWidth = Math.min(panelWidth, maxPanelWidth);
  const drawerWidth = docked ? dockWidth : Math.min(720, viewport);
  const compactComposer = drawerWidth < 440;
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState('');
  const draftRevision = useRef(0);
  const [mentions, setMentions] = useState<AssistantMention[]>([]);
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const nextImage = useRef(1);
  const [references, setReferences] = useState<DraftReference[]>([]);
  const referencesRef = useRef<DraftReference[]>([]);
  const nextReference = useRef(1);
  const attachmentEpoch = useRef(0);
  const pendingFileReads = useRef(0);
  const [readingFiles, setReadingFiles] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const imageUpload = useRef<HTMLDivElement>(null);
  const [addingLink, setAddingLink] = useState(false);
  const nextEntry = useRef(1);
  const [logMeta, setLogMeta] = useState<{
    key: string;
    value: AttachmentMetadata;
  }>();
  const logMetadata = logMeta?.key === contextKey ? logMeta.value : undefined;
  const [retry, setRetry] = useState<ChatTurn>();
  const [excludedContext, setExcludedContext] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const lastDeployment = useRef<DeploymentTarget | undefined>(undefined);
  const activeRequest = useRef<AbortController | undefined>(undefined);
  const activeTurn = useRef<ChatTurn>();
  const followTail = useRef(true);
  const [unseen, setUnseen] = useState(false);
  const chatBodyRef = useRef<HTMLDivElement>(null);
  const { initialize: initializeChatScroller } = useOverlayScroller({
    defer: false
  });
  const inputRef = useRef<ComponentRef<typeof Input.TextArea>>(null);
  const menuRef = useRef<ComposerMenu>(null);

  const loadModels = async () => {
    modelRequest.current?.abort();
    const controller = new AbortController();
    modelRequest.current = controller;
    setModelList({ status: 'loading' });
    let nextModels;
    try {
      nextModels = await getAssistantModels(controller.signal);
    } catch {
      if (!controller.signal.aborted) setModelList({ status: 'error' });
      return;
    }
    if (controller.signal.aborted) return;
    setModelList({ status: 'loaded', models: nextModels });
    if (!savedSelection) {
      const model = pickDefaultAssistantModel(nextModels);
      if (model) onSelectModel(model, true);
    }
  };

  const handleOpen = () => {
    if (open) return;
    setOpen(true);
    void loadModels();
  };

  useEffect(
    () => () => {
      modelRequest.current?.abort();
      activeRequest.current?.abort();
      attachmentEpoch.current += 1;
    },
    []
  );
  useEffect(() => {
    const onResize = () => setViewport(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useLayoutEffect(() => {
    const element = resizableRef.current?.resizable;
    if (!docked || !element) {
      document.documentElement.style.setProperty(assistantDockInset, '0px');
      return;
    }

    const syncInset = () => updateDockInset(element);
    const observer = new ResizeObserver(syncInset);
    syncInset();
    observer.observe(element, { box: 'border-box' });
    window.addEventListener('resize', syncInset);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncInset);
      document.documentElement.style.setProperty(assistantDockInset, '0px');
    };
  }, [docked]);
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      setOtherDrawerOpen(
        !!document.querySelector(
          '.ant-drawer.ant-drawer-open:not(.gpustack-assistant-drawer)'
        )
      );
    };
    update();
    const observer = new window.MutationObserver(update);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ['class']
    });
    return () => observer.disconnect();
  }, [open]);
  useEffect(() => {
    if (!openRequest) return;
    handleOpen();
    setExcludedContext('');
    draftRevision.current += 1;
    setInput((draft) =>
      draft.trim()
        ? draft
        : intl.formatMessage({ id: 'assistant.analyzeLogsPrompt' })
    );
  }, [openRequest]);
  useEffect(() => {
    if (open && openRequest) inputRef.current?.focus({ preventScroll: true });
  }, [open, openRequest]);
  useEffect(() => setLogTarget(undefined), [routeKey]);

  useLayoutEffect(() => {
    const viewport = chatBodyRef.current;
    if (visibleOpen && viewport) {
      // Keep the conversation's existing scroll node as the viewport.
      initializeChatScroller({ target: viewport, elements: { viewport } });
    }
  }, [visibleOpen, initializeChatScroller]);

  const scrollToBottom = () => {
    const body = chatBodyRef.current;
    if (body) body.scrollTop = body.scrollHeight;
    followTail.current = true;
    setUnseen(false);
  };
  useLayoutEffect(() => {
    if (!visibleOpen || !chatBodyRef.current) return;
    if (followTail.current)
      chatBodyRef.current.scrollTop = chatBodyRef.current.scrollHeight;
    else setUnseen(true);
  }, [entries, error, visibleOpen, sending]);

  const handleClose = () => {
    modelRequest.current?.abort();
    setOpen(false);
  };
  const handleModelManagement = (path: string) => {
    handleClose();
    navigate(path);
  };
  const handleViewLogs = (target: DeploymentLogTarget) => {
    setLogTarget(target);
    if (!docked) handleClose();
  };
  const stop = () => {
    activeRequest.current?.abort();
    activeRequest.current = undefined;
    const turn = activeTurn.current;
    activeTurn.current = undefined;
    if (turn) {
      setEntries((previous) =>
        previous.map((entry) =>
          entry === turn.partial
            ? { ...entry, inProgress: false, stopped: true, omitted: true }
            : entry === turn.entry
              ? { ...entry, omitted: true }
              : entry
        )
      );
    }
    setSending(false);
  };

  const reset = (newConversation: boolean) => {
    stop();
    lastDeployment.current = undefined;
    setEntries([]);
    setRetry(undefined);
    setMentions([]);
    setError('');
    scrollToBottom();
    if (newConversation) {
      setInput('');
      setImages([]);
      nextImage.current = 1;
      attachmentEpoch.current += 1;
      pendingFileReads.current = 0;
      setReadingFiles(false);
      storeReferences([]);
      nextReference.current = 1;
      setAddingLink(false);
      setLogMeta(undefined);
      clearExcerpt();
    }
  };

  const addImages = (newImages: { dataUrl: string }[]) => {
    if (
      newImages.some(
        ({ dataUrl }) =>
          !imageType.test(dataUrl) || dataUrl.length > MAX_IMAGE_URL_LENGTH
      )
    ) {
      setError(t('images.invalid'));
      return;
    }
    const additions = newImages.map(({ dataUrl }) => ({
      index: nextImage.current++,
      dataUrl
    }));
    draftRevision.current += 1;
    setImages((previous) => {
      if (previous.length + additions.length > MAX_IMAGES) return previous;
      return [...previous, ...additions];
    });
    setError(
      images.length + additions.length > MAX_IMAGES ? t('images.invalid') : ''
    );
  };

  const storeReferences = (next: DraftReference[]) => {
    referencesRef.current = next;
    setReferences(next);
  };

  const referenceLabel = (kind: DraftReference['kind'], index: number) =>
    intl.formatMessage({ id: 'assistant.attachment.' + kind }, { index });

  const referenceText = (reference: DraftReference) =>
    serializeReference(
      reference,
      referenceLabel(reference.kind, reference.index),
      t('attachment.linkNotice')
    );

  const updateReferences = (next: DraftReference[]) => {
    if (next.length > MAX_DRAFT_REFERENCES) {
      setError(t('attachment.tooMany'));
      return false;
    }
    if (exceedsMessageLimit(next.map(referenceText).join('\n\n'))) {
      setError(t('attachment.messageTooLong'));
      return false;
    }
    draftRevision.current += 1;
    storeReferences(next);
    setError('');
    return true;
  };

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    if (files.length + referencesRef.current.length > MAX_DRAFT_REFERENCES) {
      setError(t('attachment.tooMany'));
      return;
    }
    const epoch = attachmentEpoch.current;
    pendingFileReads.current += 1;
    setReadingFiles(true);
    try {
      const selected = await Promise.all(files.map(readTextFile));
      if (epoch !== attachmentEpoch.current) return;
      const additions = selected.map((file, index) => ({
        ...file,
        index: nextReference.current + index
      }));
      if (updateReferences([...referencesRef.current, ...additions]))
        nextReference.current += additions.length;
    } catch {
      if (epoch === attachmentEpoch.current)
        setError(t('attachment.invalidFile'));
    } finally {
      if (epoch === attachmentEpoch.current) {
        pendingFileReads.current -= 1;
        setReadingFiles(pendingFileReads.current > 0);
      }
    }
  };

  const handleCommand = (command: AttachmentCommand) => {
    if (command === 'image') {
      imageUpload.current
        ?.querySelector<HTMLInputElement>('input[type="file"]')
        ?.click();
    } else if (command === 'file') {
      fileInput.current?.click();
    } else if (referencesRef.current.length >= MAX_DRAFT_REFERENCES) {
      setError(t('attachment.tooMany'));
    } else {
      setAddingLink(true);
    }
  };

  const selectMention = (mention: AssistantMention) => {
    draftRevision.current += 1;
    setMentions((current) =>
      current.length >= MAX_MENTIONS ||
      current.some((selected) => mentionKey(selected) === mentionKey(mention))
        ? current
        : [...current, mention]
    );
  };
  const removeMention = (mention: AssistantMention) => {
    draftRevision.current += 1;
    setMentions((current) =>
      current.filter((selected) => mentionKey(selected) !== mentionKey(mention))
    );
  };
  const mentionLabel = (mention: AssistantMention) =>
    t('mention.kind.' + mention.kind) + ' · ' + mention.name;
  const hasContext = excludedContext !== contextKey;
  const contextWorkerId =
    context.resource === 'worker' ? context.resource_id : undefined;
  const contextModelId =
    context.resource === 'model'
      ? (context.resource_id ?? context.model_id)
      : context.model_id;
  const matchesPage = (mention: AssistantMention) =>
    hasContext &&
    ((mention.kind === 'deployment' && mention.id === contextModelId) ||
      (mention.kind === 'worker' && mention.id === contextWorkerId));
  const showContextLabel =
    hasContext &&
    contextLabel &&
    (!mentions.some(matchesPage) || context.excerpt);

  const mentionPrompt = () => {
    const names = (kind: AssistantMention['kind']) =>
      intl.formatList(
        mentions.filter((item) => item.kind === kind).map((item) => item.name)
      );
    const catalog = names('catalog');
    const deployments = names('deployment');
    const workers = names('worker');
    const prompts = [];
    const format = (id: string, values: Record<string, string>) =>
      intl.formatMessage({ id: 'assistant.mention.prompt.' + id }, values);
    if (catalog) {
      prompts.push(
        format(workers ? 'deployOn' : 'deploy', { models: catalog, workers })
      );
    }
    if (deployments) prompts.push(format('inspect', { names: deployments }));
    if (workers && !catalog)
      prompts.push(format('inspect', { names: workers }));
    return prompts.join('\n');
  };

  const imageLabel = (index: number) =>
    intl.formatMessage({ id: 'assistant.attachment.image' }, { index });
  const logLabel = (index: number) =>
    intl.formatMessage({ id: 'assistant.attachment.log' }, { index });
  const logIndex =
    entries.filter(
      (entry) =>
        entry.evidence && !entry.omitted && entry !== activeTurn.current?.entry
    ).length + 1;

  const handleSend = (override?: {
    content?: string;
    mode?: AssistantMode;
    questionEntry?: ChatEntry;
  }) => {
    const { excerpt, captured_at, restart, ...pageContext } = context;
    const fromComposer = override?.content === undefined;
    const selectedMentions = fromComposer ? mentions : [];
    const draftText = override?.content ?? input;
    const content = draftText.trim()
      ? draftText
      : selectedMentions.length
        ? mentionPrompt()
        : '';
    const pageMentions = selectedMentions.filter(matchesPage);
    const mentionsPageModel = pageMentions.some(
      ({ kind }) => kind === 'deployment'
    );
    if (
      pageMentions.some(({ kind }) => kind === 'worker') ||
      (mentionsPageModel &&
        (!pageContext.resource || pageContext.resource === 'model'))
    ) {
      delete pageContext.resource;
      delete pageContext.resource_id;
      delete pageContext.name;
    }
    if (mentionsPageModel) delete pageContext.model_id;
    const previousDeploymentId = lastDeployment.current?.id;
    const mentionsPreviousDeployment = selectedMentions.some(
      ({ kind, id }) => kind === 'deployment' && id === previousDeploymentId
    );
    const attachments = fromComposer ? images : [];
    const logSource =
      hasContext && context.tab === 'logs' && restart
        ? intl.formatMessage(
            { id: 'assistant.logSource' },
            {
              source:
                restart === 'previous' || restart === 'current'
                  ? t('logRun.' + restart)
                  : restart,
              container: context.selected || t('logRun.defaultContainer')
            }
          )
        : undefined;
    const entry: ChatEntry = {
      id: nextEntry.current++,
      role: 'user',
      content,
      logSource,
      ...(hasContext &&
        contextLabel &&
        (!pageMentions.length || excerpt) && { contextLabel }),
      ...(selectedMentions.length && { mentions: selectedMentions }),
      ...(fromComposer && references.length && { references }),
      ...(attachments.length && {
        imageAttachments: attachments,
        images: attachments.map(({ dataUrl }) => dataUrl)
      }),
      ...(hasContext &&
        excerpt &&
        context.resource_id &&
        context.resource === 'instance' && {
          logMetadata,
          logIndex,
          evidence: {
            instance_id: context.resource_id,
            excerpt,
            captured_at: captured_at ?? new Date().toISOString(),
            container: context.selected,
            restart
          }
        })
    };
    return sendTurn(
      {
        entry,
        mode: override?.mode ?? 'auto',
        draftText: fromComposer ? draftText : undefined,
        context: {
          ...(hasContext
            ? pageContext
            : { path: context.path, title: context.title }),
          ...(previousDeploymentId &&
            !mentionsPreviousDeployment && {
              deployment_id: previousDeploymentId
            })
        },
        questionEntry: override?.questionEntry,
        clearExcerpt: excerpt || openRequest ? clearExcerpt : undefined
      },
      fromComposer
    );
  };

  const sendTurn = async (turn: ChatTurn, fromComposer = false) => {
    const entry = turn.entry.omitted
      ? { ...turn.entry, omitted: false }
      : turn.entry;
    turn = { ...turn, entry };
    if (
      !selection ||
      (fromComposer && pendingFileReads.current > 0) ||
      (!entry.content &&
        !entry.images?.length &&
        !entry.evidence &&
        !entry.references?.length) ||
      activeRequest.current
    )
      return;
    const keptEntries = entries.filter(
      (item) => item !== retry?.entry && item !== retry?.partial
    );
    const messages = [
      ...keptEntries.filter(
        (message) =>
          !message.inProgress &&
          !message.omitted &&
          (!!message.content.trim() ||
            !!message.images?.length ||
            !!message.evidence ||
            !!message.references?.length)
      ),
      entry
    ]
      .slice(-contextMessages)
      .map(
        ({
          role,
          content,
          images,
          imageAttachments,
          evidence,
          logMetadata,
          logIndex,
          logSource,
          references,
          receipt
        }) => {
          const labels = [
            ...(imageAttachments || []).map((image) => ({
              ...image,
              fallback: imageLabel(image.index)
            })),
            ...(logMetadata
              ? [{ ...logMetadata, fallback: logLabel(logIndex ?? 1) }]
              : [])
          ].filter(({ name, note }) => name || note);
          return {
            role,
            content: [
              content,
              logSource ||
                (!content && evidence ? t('historicalLog') : undefined),
              ...labels.map(({ name, note, fallback }) =>
                [fallback, name, note].filter(Boolean).join(' · ')
              ),
              ...(references ?? []).map(referenceText)
            ]
              .filter(Boolean)
              .join('\n\n'),
            ...(images?.length && { images }),
            ...(evidence && { evidence }),
            ...(receipt && {
              receipt: {
                model_id: receipt.model_id,
                operation: receipt.operation,
                state: receipt.state
              }
            })
          };
        }
      );
    if (exceedsMessageLimit(messages.at(-1)?.content ?? '')) {
      setError(t('attachment.messageTooLong'));
      return;
    }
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
    const submittedDraftRevision = draftRevision.current;
    activeRequest.current = controller;
    activeTurn.current = turn;
    const pending: ChatEntry = {
      id: nextEntry.current++,
      role: 'assistant',
      content: '',
      inProgress: true
    };
    turn.partial = pending;
    followTail.current = true;
    setUnseen(false);
    setSending(true);
    setEntries((previous) => [
      ...previous.filter(
        (item) => item !== retry?.entry && item !== retry?.partial
      ),
      entry,
      pending
    ]);
    if (fromComposer) {
      setInput('');
      setMentions([]);
      setImages([]);
      nextImage.current = 1;
      storeReferences([]);
      nextReference.current = 1;
    }
    setRetry(undefined);
    setError('');
    try {
      const reply = await sendAssistantChat(
        messages,
        turn.context,
        selection,
        rounds,
        contextMessages,
        controller.signal,
        (event) => {
          if (controller.signal.aborted) return;
          const old = turn.partial;
          const next: ChatEntry = {
            id: pending.id,
            role: 'assistant',
            content:
              (old?.content ?? '') + (event.type === 'text' ? event.data : ''),
            inProgress: true,
            steps: updateToolSteps(old?.steps, event)
          };
          turn.partial = next;
          setEntries((previous) =>
            previous.map((item) => (item === old ? next : item))
          );
        },
        turn.mode,
        intl.locale,
        entry.mentions
      );
      if (controller.signal.aborted) return;
      turn.clearExcerpt?.();
      const complete: ChatEntry = {
        id: pending.id,
        role: 'assistant',
        content:
          reply.actions.length && !reply.message.trim()
            ? t('confirmationRequired')
            : reply.message,
        actions: reply.actions,
        choices: reply.choices,
        questions: reply.questions,
        sources: reply.sources,
        notice: reply.notice,
        steps: turn.partial?.steps
      };
      setEntries((previous) =>
        previous.map((item) => {
          if (item === turn.partial) return complete;
          if (item === turn.questionEntry)
            return { ...item, answeredSummary: entry.content };
          if (
            item.questions?.length &&
            !item.answeredSummary &&
            !item.questionSuperseded
          ) {
            return { ...item, questionSuperseded: true };
          }
          return item;
        })
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      const old = turn.partial;
      const failed = old && { ...old, inProgress: false, omitted: true };
      const failedInput = { ...entry, omitted: true };
      setEntries((previous) =>
        previous.map((item) =>
          item === old ? failed! : item === entry ? failedInput : item
        )
      );
      const restoreDraft =
        fromComposer && draftRevision.current === submittedDraftRevision;
      if (restoreDraft) {
        setInput(turn.draftText ?? entry.content);
        setMentions(entry.mentions ?? []);
        setImages(entry.imageAttachments ?? []);
        storeReferences(entry.references ?? []);
        nextReference.current =
          1 +
          Math.max(
            0,
            ...(entry.references ?? []).map((reference) => reference.index)
          );
        nextImage.current =
          1 +
          Math.max(
            0,
            ...(entry.imageAttachments ?? []).map((image) => image.index)
          );
      }
      setRetry({
        ...turn,
        entry: failedInput,
        partial: failed,
        restoredDraftRevision: restoreDraft ? submittedDraftRevision : undefined
      });
      setError(getRequestError(error, t('chat.error')));
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = undefined;
        activeTurn.current = undefined;
        setSending(false);
      }
    }
  };

  const handleQuickStart = (mode: AssistantMode) => {
    if (mode === 'deploy') {
      menuRef.current?.open(t('quickStart.deploy.prompt'));
      return;
    }
    void handleSend({ content: t(`quickStart.${mode}.prompt`), mode });
  };

  const receipt = (content: string, receipt?: OperationReceipt) =>
    setEntries((previous) => [
      ...previous,
      { id: nextEntry.current++, role: 'assistant', content, receipt }
    ]);

  const adjustAction = (entry: ChatEntry, index: number) => {
    const action = entry.actions?.[index];
    if (sending || !action || entry.supersededActions?.includes(index)) return;
    const name =
      action.type === 'deploy_model'
        ? action.payload.name
        : action.type === 'create_benchmark'
          ? action.payload.name
          : action.model_name;
    const prompt = intl.formatMessage(
      { id: 'assistant.adjustPrompt' },
      { name }
    );
    draftRevision.current += 1;
    setInput((draft) => [draft.trimEnd(), prompt].filter(Boolean).join('\n'));
    setEntries((entries) =>
      entries.map((item) =>
        item === entry
          ? {
              ...item,
              supersededActions: [...(item.supersededActions ?? []), index]
            }
          : item
      )
    );
    inputRef.current?.focus();
  };

  const composerActionLabel = t(sending ? 'stop' : 'send');
  const showModelRequired =
    unavailableSelection || (!selection && !!models && entries.length > 0);
  const showModelOnboarding =
    !entries.length && models && !pickDefaultAssistantModel(models);

  return (
    <DeploymentLogsContext.Provider value={handleViewLogs}>
      {logTarget && (
        <Suspense fallback={null}>
          <ViewLogsModal
            key={logTarget.url}
            {...logTarget}
            open
            onCancel={() => setLogTarget(undefined)}
          />
        </Suspense>
      )}
      {actionContainer &&
        createPortal(
          <Tooltip
            title={<span style={{ whiteSpace: 'nowrap' }}>{t('title')}</span>}
          >
            <Button
              type="text"
              size="small"
              icon={<AssistantIcon size={24} />}
              className={styles.headerAction}
              style={{ width: 28, height: 28 }}
              aria-label={t('title')}
              aria-pressed={open}
              onClick={open ? handleClose : handleOpen}
            />
          </Tooltip>,
          actionContainer
        )}
      <Resizable
        ref={resizableRef}
        size={{ width: docked ? dockWidth : 0 }}
        minWidth={docked ? 360 : 0}
        maxWidth={docked ? maxPanelWidth : undefined}
        enable={{ left: docked }}
        handleStyles={docked ? { left: { zIndex: 601 } } : undefined}
        onResize={(_event, _direction, element) => {
          if (docked) updateDockInset(element);
        }}
        onResizeStop={(_event, _direction, element) =>
          setPanelWidth(element.offsetWidth)
        }
        style={{
          alignSelf: 'stretch',
          ...(otherDrawerOpen && { display: 'none' }),
          ...(docked && {
            marginBlock: 'var(--page-content-padding)',
            marginInlineEnd: 'var(--page-content-padding)'
          })
        }}
      >
        <GSDrawer
          rootClassName="gpustack-assistant-drawer"
          open={visibleOpen}
          closable={false}
          size={docked ? '100%' : 720}
          getContainer={false}
          zIndex={docked ? 600 : 1000}
          rootStyle={{ position: docked ? 'absolute' : 'fixed' }}
          mask={!docked}
          keyboard={!docked}
          focusable={{
            trap: !docked,
            focusTriggerAfterClose: !logTarget && !otherDrawerOpen
          }}
          afterOpenChange={(visible) => {
            if (visible && openRequest)
              inputRef.current?.focus({ preventScroll: true });
          }}
          title={
            <Flex justify="space-between" align="center" gap="small">
              <span style={{ whiteSpace: 'nowrap' }}>{t('title')}</span>
              <Flex gap="small" align="center">
                <Tooltip title={t('newConversation')}>
                  <Button
                    size="small"
                    type="text"
                    className="gpustack-assistant-header-icon"
                    icon={<PlusOutlined />}
                    aria-label={t('newConversation')}
                    onClick={() => reset(true)}
                  />
                </Tooltip>
                <Tooltip title={t('settings.title')}>
                  <Button
                    size="small"
                    type="text"
                    className="gpustack-assistant-header-icon"
                    icon={<SettingOutlined />}
                    aria-label={t('settings.title')}
                    onClick={() => setSettingsOpen(true)}
                  />
                </Tooltip>
                <Tooltip title={t('close')}>
                  <Button
                    size="small"
                    type="text"
                    className="gpustack-assistant-header-icon"
                    icon={<CloseOutlined />}
                    aria-label={t('close')}
                    onClick={handleClose}
                  />
                </Tooltip>
              </Flex>
            </Flex>
          }
          onClose={handleClose}
          styles={{
            wrapper: {
              maxWidth: '100vw',
              ...(docked && { boxShadow: 'none' })
            },
            section: docked
              ? {
                  borderRadius: 'var(--border-radius-container)',
                  border: '1px solid var(--color-border-container)',
                  overflow: 'hidden'
                }
              : undefined,
            body: {
              height: 'auto',
              minHeight: 0,
              paddingInline: 'var(--ant-padding-lg)',
              overflow: 'hidden'
            }
          }}
          footer={
            <Flex vertical gap="small">
              {(showContextLabel ||
                !!images.length ||
                !!references.length ||
                !!mentions.length ||
                (hasContext && !!context.excerpt)) && (
                <Flex wrap gap="small">
                  {mentions.map((mention) => (
                    <Tag
                      key={mentionKey(mention)}
                      color="processing"
                      closable
                      onClose={() => removeMention(mention)}
                    >
                      {mentionLabel(mention)}
                    </Tag>
                  ))}
                  {showContextLabel && (
                    <Tag
                      closable
                      onClose={() => {
                        setExcludedContext(contextKey);
                        if (context.excerpt) clearExcerpt();
                      }}
                    >
                      {contextLabel}
                      {context.tab && ' · ' + context.tab}
                      {context.selected &&
                        context.selected !== context.name &&
                        ' · ' + context.selected}
                    </Tag>
                  )}
                  {context.excerpt && excludedContext !== contextKey && (
                    <AttachmentChip
                      key={contextKey}
                      fallback={logLabel(logIndex)}
                      metadata={logMetadata}
                      details={[
                        context.selected,
                        context.captured_at,
                        context.restart
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      onChange={(value) =>
                        setLogMeta({ key: contextKey, value })
                      }
                      onRemove={clearExcerpt}
                    >
                      <Typography.Text style={{ whiteSpace: 'pre-wrap' }}>
                        {context.excerpt}
                      </Typography.Text>
                    </AttachmentChip>
                  )}
                  {references.map((reference) => (
                    <AttachmentChip
                      key={reference.index}
                      fallback={referenceLabel(reference.kind, reference.index)}
                      metadata={reference}
                      details={
                        reference.kind === 'file'
                          ? reference.filename
                          : reference.url
                      }
                      onChange={({ name, note, url }) =>
                        updateReferences(
                          referencesRef.current.map((item) =>
                            item !== reference
                              ? item
                              : item.kind === 'link'
                                ? { ...item, name, note, url: url ?? item.url }
                                : { ...item, name, note }
                          )
                        )
                      }
                      onRemove={() =>
                        updateReferences(
                          referencesRef.current.filter(
                            (item) => item !== reference
                          )
                        )
                      }
                    >
                      {reference.kind === 'file' && (
                        <OverlayScroller maxHeight={180} style={{ padding: 0 }}>
                          <Typography.Text
                            style={{
                              whiteSpace: 'pre-wrap',
                              overflowWrap: 'anywhere'
                            }}
                          >
                            {reference.text}
                          </Typography.Text>
                        </OverlayScroller>
                      )}
                    </AttachmentChip>
                  ))}
                  {images.map((image) => (
                    <AttachmentChip
                      key={image.index}
                      fallback={imageLabel(image.index)}
                      metadata={image}
                      onChange={(metadata) =>
                        setImages((previous) =>
                          previous.map((item) =>
                            item === image ? { ...item, ...metadata } : item
                          )
                        )
                      }
                      onRemove={() =>
                        setImages((previous) =>
                          previous.filter((item) => item !== image)
                        )
                      }
                    >
                      <Image
                        src={image.dataUrl}
                        width={100}
                        alt={image.name || imageLabel(image.index)}
                      />
                    </AttachmentChip>
                  ))}
                </Flex>
              )}
              <ComposerInput
                inputRef={inputRef}
                menuRef={menuRef}
                value={input}
                drawerWidth={drawerWidth}
                sending={sending}
                mentions={mentions}
                onChange={(value) => {
                  draftRevision.current += 1;
                  setInput(value);
                }}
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
                onCommand={handleCommand}
                onSelectMention={selectMention}
                onSend={() => void handleSend()}
              />
              {readingFiles && (
                <Typography.Text type="secondary" role="status">
                  {t('attachment.reading')}
                </Typography.Text>
              )}
              {showModelRequired && (
                <Typography.Text id="assistant-model-required" type="secondary">
                  {t(
                    unavailableSelection
                      ? 'settings.unavailable'
                      : 'composer.required'
                  )}
                </Typography.Text>
              )}
              <Flex align="center" justify="end" gap="small" wrap>
                <span style={{ marginInlineEnd: 'auto', flexShrink: 0 }}>
                  <Dropdown
                    trigger={['click']}
                    menu={{
                      items: attachmentCommands.map((command) => ({
                        key: command,
                        label: t('command.' + command)
                      })),
                      onClick: ({ key }) => {
                        const command = attachmentCommands.find(
                          (item) => item === key
                        );
                        if (command) handleCommand(command);
                      }
                    }}
                  >
                    <Button
                      type="text"
                      icon={<PaperClipOutlined />}
                      aria-label={t('command.attachments')}
                      title={t('command.attachments')}
                    />
                  </Dropdown>
                </span>
                <div ref={imageUpload} hidden>
                  <UploadImg
                    accept={imageAccept}
                    title={t('images.upload')}
                    handleUpdateImgList={addImages}
                  />
                </div>
                <input
                  ref={fileInput}
                  type="file"
                  aria-label={t('command.file')}
                  accept={textFileAccept}
                  multiple
                  hidden
                  onChange={(event) => {
                    const files = Array.from(event.currentTarget.files ?? []);
                    event.currentTarget.value = '';
                    void addFiles(files);
                  }}
                />
                <Flex
                  justify="end"
                  style={{
                    flex: '1 1 var(--ant-control-height-lg)',
                    minWidth: 'var(--ant-control-height-lg)',
                    maxWidth: 220
                  }}
                >
                  {open && (
                    <ComposerPicker
                      list={modelList}
                      selection={selection}
                      disabled={sending}
                      canManageModels={canSeeOrgAdmin}
                      onSelect={onSelectModel}
                      onRefresh={loadModels}
                      onNavigate={handleClose}
                    />
                  )}
                </Flex>
                <Tooltip
                  title={compactComposer ? composerActionLabel : undefined}
                >
                  <Button
                    type={sending ? 'default' : 'primary'}
                    aria-label={composerActionLabel}
                    icon={sending ? <StopOutlined /> : <SendOutlined />}
                    aria-describedby={
                      !sending && showModelRequired
                        ? 'assistant-model-required'
                        : undefined
                    }
                    disabled={
                      !sending &&
                      (readingFiles ||
                        !selection ||
                        (!input.trim() &&
                          !mentions.length &&
                          !images.length &&
                          !references.length &&
                          (!context.excerpt || excludedContext === contextKey)))
                    }
                    onClick={sending ? stop : () => void handleSend()}
                    style={{ flexShrink: 0 }}
                  >
                    {!compactComposer && composerActionLabel}
                  </Button>
                </Tooltip>
              </Flex>
            </Flex>
          }
        >
          <Flex
            vertical
            style={{ height: '100%', minHeight: 0, position: 'relative' }}
          >
            <Flex
              vertical
              gap="middle"
              ref={chatBodyRef}
              data-overlayscrollbars-initialize
              onScroll={(event) => {
                const body = event.currentTarget;
                followTail.current =
                  body.scrollHeight - body.scrollTop - body.clientHeight <= 36;
                if (followTail.current) setUnseen(false);
              }}
              style={{
                height: '100%',
                overflowY: 'auto',
                overflowAnchor: 'none'
              }}
            >
              {!entries.length && selection && (
                <>
                  <Typography.Text type="secondary">
                    {t('welcome')}
                  </Typography.Text>
                  <Flex wrap gap="small">
                    {quickStartModes.map((mode) => (
                      <Button
                        key={mode}
                        disabled={sending}
                        onClick={() => handleQuickStart(mode)}
                      >
                        {t(`quickStart.${mode}.label`)}
                      </Button>
                    ))}
                  </Flex>
                </>
              )}
              {open && modelList.status === 'loading' && (
                <Flex justify="center" style={{ margin: 'auto' }}>
                  <Spin />
                </Flex>
              )}
              {modelList.status === 'error' && (
                <Alert
                  type="error"
                  title={t('settings.loadFailed')}
                  showIcon
                  action={
                    <Button size="large" onClick={() => void loadModels()}>
                      {t('composer.retry')}
                    </Button>
                  }
                />
              )}
              {showModelOnboarding && (
                <Flex
                  vertical
                  align="center"
                  gap="middle"
                  className={styles.onboarding}
                >
                  <Flex
                    align="center"
                    justify="center"
                    className={styles.badge}
                  >
                    <AssistantIcon size={28} />
                  </Flex>
                  <Flex vertical gap="small">
                    <h2 className={styles.title}>{t('onboarding.title')}</h2>
                    <Typography.Text type="secondary">
                      {t(
                        canSeeOrgAdmin
                          ? 'onboarding.manage'
                          : 'onboarding.contactAdmin'
                      )}
                    </Typography.Text>
                  </Flex>
                  {canSeeOrgAdmin && (
                    <Flex justify="center" gap="small" wrap>
                      <Button
                        type="primary"
                        onClick={() =>
                          handleModelManagement('/models/deployments')
                        }
                      >
                        {t('onboarding.deployModel')}
                      </Button>
                      <Button
                        onClick={() =>
                          handleModelManagement('/models/providers')
                        }
                      >
                        {t('onboarding.addProvider')}
                      </Button>
                    </Flex>
                  )}
                </Flex>
              )}
              {entries.map((entry, index) => (
                <Flex
                  key={entry.id}
                  vertical
                  gap="small"
                  align={entry.role === 'user' ? 'end' : 'stretch'}
                  style={{ minWidth: 0, overflowWrap: 'anywhere' }}
                >
                  {entry.contextLabel && <Tag>{entry.contextLabel}</Tag>}
                  {!!entry.mentions?.length && (
                    <Flex wrap gap="small" justify="end">
                      {entry.mentions.map((mention) => (
                        <Tag key={mentionKey(mention)}>
                          {mentionLabel(mention)}
                        </Tag>
                      ))}
                    </Flex>
                  )}
                  {!!entry.steps?.length && (
                    <ToolActivity
                      steps={entry.steps}
                      running={!!entry.inProgress}
                      stopped={!!entry.stopped}
                    />
                  )}
                  {entry.stopped && !entry.steps?.length && (
                    <Typography.Text type="secondary">
                      {t('activity.stopped')}
                    </Typography.Text>
                  )}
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
                        <CopyButton
                          text={entry.content}
                          size="small"
                          type="text"
                        />
                      </div>
                    ))}
                  {entry.evidence && (
                    <details>
                      <summary>
                        {entry.logMetadata?.name ||
                          logLabel(entry.logIndex ?? 1)}{' '}
                        · #{entry.evidence.instance_id} ·{' '}
                        {[
                          entry.evidence.container,
                          entry.evidence.captured_at,
                          entry.logMetadata?.note
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </summary>
                      <Typography.Text style={{ whiteSpace: 'pre-wrap' }}>
                        {entry.evidence.excerpt}
                      </Typography.Text>
                    </details>
                  )}
                  {entry.references?.map((reference) => (
                    <details
                      key={reference.index}
                      style={{ maxWidth: '100%', overflowWrap: 'anywhere' }}
                    >
                      <summary>
                        {reference.name ||
                          referenceLabel(reference.kind, reference.index)}
                      </summary>
                      <Typography.Text style={{ whiteSpace: 'pre-wrap' }}>
                        {reference.kind === 'file'
                          ? [reference.filename, reference.note, reference.text]
                              .filter(Boolean)
                              .join('\n')
                          : [
                              t('attachment.linkNotice'),
                              reference.url,
                              reference.note
                            ]
                              .filter(Boolean)
                              .join('\n')}
                      </Typography.Text>
                    </details>
                  ))}
                  {!!entry.images?.length && (
                    <Flex wrap gap="small">
                      {entry.imageAttachments?.map((image) => (
                        <Flex key={image.index} vertical gap="small">
                          <Image
                            src={image.dataUrl}
                            width={100}
                            alt={image.name || imageLabel(image.index)}
                          />
                          <Typography.Text type="secondary">
                            {image.name || imageLabel(image.index)}
                          </Typography.Text>
                          {image.note && (
                            <Typography.Text type="secondary">
                              {image.note}
                            </Typography.Text>
                          )}
                        </Flex>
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
                  {!!entry.questions?.length && (
                    <QuestionCard
                      questions={entry.questions}
                      locked={!!entry.questionSuperseded}
                      submitting={sending}
                      answeredSummary={entry.answeredSummary}
                      onSubmit={(content) =>
                        void handleSend({ content, questionEntry: entry })
                      }
                    />
                  )}
                  {entry.role === 'assistant' &&
                    index === entries.length - 1 &&
                    entry.choices?.map((choice, choiceIndex) => (
                      <Card
                        key={choiceIndex}
                        size="small"
                        title={choice.title}
                        styles={{ title: { whiteSpace: 'normal' } }}
                      >
                        <Flex vertical gap="small">
                          {choice.options.map((option, optionIndex) => (
                            <Button
                              key={optionIndex}
                              disabled={sending}
                              style={{
                                height: 'auto',
                                whiteSpace: 'normal',
                                textAlign: 'start'
                              }}
                              onClick={() =>
                                void handleSend({ content: option.prompt })
                              }
                            >
                              <Flex vertical align="start">
                                <span>{option.label}</span>
                                {option.description && (
                                  <Typography.Text type="secondary">
                                    {option.description}
                                  </Typography.Text>
                                )}
                              </Flex>
                            </Button>
                          ))}
                        </Flex>
                      </Card>
                    ))}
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
                        superseded={entry.supersededActions?.includes(index)}
                        onAdjust={
                          sending ? undefined : () => adjustAction(entry, index)
                        }
                        entryMessage={entry.content}
                        canDeploy={canSeeOrgAdmin}
                        onNavigate={handleClose}
                        onReceipt={receipt}
                        active={open}
                        onCreated={(target) => {
                          lastDeployment.current = target;
                        }}
                      />
                    ) : action.type === 'create_benchmark' ? (
                      <BenchmarkActionCard
                        key={index}
                        action={action}
                        superseded={entry.supersededActions?.includes(index)}
                        onAdjust={
                          sending ? undefined : () => adjustAction(entry, index)
                        }
                        canDeploy={canSeeOrgAdmin}
                        onNavigate={handleClose}
                        onReceipt={receipt}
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
                          superseded={entry.supersededActions?.includes(index)}
                          onAdjust={
                            sending
                              ? undefined
                              : () => adjustAction(entry, index)
                          }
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
              {sending &&
                !entries.some(
                  (entry) => entry.inProgress && entry.steps?.length
                ) && (
                  <Flex align="center" gap="small" role="status">
                    <Spin size="small" />
                    <Typography.Text type="secondary">
                      {t('waiting')}
                    </Typography.Text>
                  </Flex>
                )}
              {error && (
                <Alert
                  type="error"
                  title={error}
                  showIcon
                  action={
                    retry && (
                      <Button
                        size="large"
                        disabled={!selection || sending}
                        onClick={() =>
                          void sendTurn(
                            retry,
                            retry.restoredDraftRevision ===
                              draftRevision.current
                          )
                        }
                      >
                        {t('composer.retry')}
                      </Button>
                    )
                  }
                />
              )}
            </Flex>
            {unseen && (
              <Button
                size="large"
                icon={<DownOutlined />}
                onClick={scrollToBottom}
                style={{
                  position: 'absolute',
                  insetBlockEnd: 'var(--ant-padding-xs)',
                  alignSelf: 'center'
                }}
              >
                {t('newContent')}
              </Button>
            )}
          </Flex>
        </GSDrawer>
      </Resizable>
      {addingLink && (
        <AttachmentEditor
          adding
          fallback={referenceLabel('link', nextReference.current)}
          initialValue={{ url: '' }}
          onClose={() => setAddingLink(false)}
          onSave={({ url, name, note }) => {
            if (!url) return false;
            const added = updateReferences([
              ...referencesRef.current,
              { kind: 'link', index: nextReference.current, url, name, note }
            ]);
            if (added) nextReference.current += 1;
            return added;
          }}
        />
      )}
      {settingsOpen && (
        <AssistantSettings
          onClose={() => setSettingsOpen(false)}
          onSave={() => {
            setSettingsOpen(false);
            if (open) void loadModels();
          }}
          sending={sending}
        />
      )}
    </DeploymentLogsContext.Provider>
  );
}
