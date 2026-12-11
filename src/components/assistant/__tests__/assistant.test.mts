import { createStore, Provider } from 'jotai';
import { createJSONStorage } from 'jotai/utils';
import { JSDOM } from 'jsdom';
import assert from 'node:assert/strict';
import { after, mock, test, type TestContext } from 'node:test';
import {
  act,
  cloneElement,
  forwardRef,
  Fragment,
  createElement as h,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode
} from 'react';
import assistantMessages from '../../../locales/en-US/assistant';
import type {
  AssistantModel,
  AssistantModels,
  AssistantReply,
  AssistantStreamEvent,
  BenchmarkAction,
  ModelAction
} from '../api';

const noop = () => null;
const container = ({ children }: { children: ReactNode }) =>
  h('div', null, children);
const button = ({
  onClick,
  disabled,
  size,
  type,
  id,
  role,
  onMouseDown,
  'aria-selected': selected,
  children,
  'aria-label': label,
  'aria-pressed': pressed,
  'aria-haspopup': popup,
  'aria-expanded': expanded,
  'aria-controls': controls,
  'aria-describedby': description
}: any) =>
  h(
    'button',
    {
      onClick,
      onMouseDown,
      disabled,
      id,
      role,
      'aria-selected': selected,
      'data-button-size': size,
      'data-button-type': type,
      'aria-label': label,
      'aria-pressed': pressed,
      'aria-haspopup': popup,
      'aria-expanded': expanded,
      'aria-controls': controls,
      'aria-describedby': description
    },
    children ?? label
  );
let observedModel: any;
let observedInstances: any[];
let deletionStatus = 200;
let modelMissing = false;
let modelReplicas = 1;
let modelVersion: string | undefined;
let savedFingerprint: string | undefined;
let failSave = false;
let failResume = false;
let canSeeOrgAdmin = true;
let assistantUserId: number | undefined = 1;
let requestSignal: AbortSignal | undefined;
const modelFetch = mock.fn(
  async (
    _id: number,
    options?: { signal?: AbortSignal; skipErrorHandler?: boolean }
  ) => {
    requestSignal = options?.signal;
    if (modelMissing) throw { isAxiosError: true, response: { status: 404 } };
    return observedModel;
  }
);
const instanceFetch = mock.fn(async () => ({ items: observedInstances }));
mock.module('../../../pages/llmodels/apis/index.ts', {
  namedExports: {
    MODELS_API: '/models',
    MODEL_INSTANCE_API: '/model-instances',
    MODEL_EVALUATIONS: '/model-evaluations',
    evaluationsModelSpec: (data: unknown) =>
      request('/model-evaluations', { method: 'POST', data }),
    queryModelDetail: modelFetch,
    queryModelInstancesList: instanceFetch,
    restartModel: (id: number) =>
      request(`/models/${id}/restart`, {
        method: 'POST',
        skipErrorHandler: true
      })
  }
});
mock.module('../../../pages/cluster-management/apis/index.ts', {
  namedExports: { CLUSTERS_API: '/clusters' }
});
mock.module('../../../pages/llmodels/components/view-logs-modal.tsx', {
  defaultExport: noop
});
const savedModel: AssistantModel = {
  source: 'deployment',
  model_id: 7,
  model: 'Qwen3-0.6B'
};
let assistantModels: AssistantModels;
let pendingModelList: Promise<AssistantModels> | undefined;
let failModelList: boolean;
const mentionResults = {
  deployments: [
    {
      id: 7,
      name: 'Deployed Qwen',
      state: 'running',
      ready_replicas: 1,
      replicas: 1
    }
  ],
  workers: [
    { id: 3, name: 'node-3', gpu_summary: '1x RTX 4090 · 21.4 GiB free' }
  ],
  catalog: [
    {
      id: 10,
      name: 'PaddleOCR',
      size: 3,
      categories: ['image'],
      capabilities: ['ocr'],
      fits_cluster: true
    },
    { id: 11, name: 'Qwen3', size: 8, categories: ['llm'], capabilities: [] }
  ]
};
const request = mock.fn(
  async (url: string, _options?: unknown): Promise<unknown> => {
    if (url === '/assistant/models') {
      if (failModelList) throw new Error('Model list unavailable');
      return pendingModelList ?? assistantModels;
    }
    if (url === '/assistant/mentions') {
      const { q } = (_options as { params: { q: string } }).params;
      return {
        deployments: mentionResults.deployments.filter(({ name }) =>
          name.toLowerCase().includes(q)
        ),
        workers: mentionResults.workers.filter(({ name }) => name.includes(q)),
        catalog: mentionResults.catalog.filter(({ name }) =>
          name.toLowerCase().includes(q)
        )
      };
    }
    if (url === '/assistant/test' || url === '/model-evaluations') return;
    if (url.startsWith('/clusters/')) return { name: 'Production' };
    if (url === '/models') return createResponse;
    if (url === '/benchmarks') return benchmarkResponse;
    if (url === '/models/7' && (_options as any)?.method === 'DELETE')
      return { status: deletionStatus };
    if (url === '/models/7/revisions') return { items: [{ revision: 2 }] };
    if (url === '/models/7/restart')
      return {
        spec_digest: 'restart-acknowledgement',
        phase: 'restarting',
        restarted: true,
        deleted_instances: []
      };
    const write = _options as any;
    if (url === '/models/7' && write?.method === 'PUT') {
      if (Object.hasOwn(write.data, 'replicas')) {
        if (failResume) throw new Error('Resume rejected');
        modelReplicas = write.data.replicas;
      } else {
        if (failSave) throw new Error('Save rejected');
        if (modelVersion) modelVersion = 'after-save';
      }
    }
    if (url === '/models/7' || url.startsWith('/models/7/'))
      return {
        name: 'confirmed-model',
        replicas: modelReplicas,
        ready_replicas: modelReplicas,
        updated_at: modelVersion,
        source: 'huggingface',
        huggingface_repo_id: 'Qwen/Qwen3-0.6B',
        description: 'old',
        configuration_fingerprint: savedFingerprint
      };
    throw new Error(`Unexpected URL: ${url}`);
  }
);

let openRequest: object | undefined;
const publishContext = mock.fn();
let currentPath = '/models/deployments/detail';
let context: ReturnType<
  typeof import('../page-context').useAssistantPageContext
>['context'] = {
  path: '/models/deployments/detail',
  model_id: 7
};
const image = 'data:image/png;base64,QQ==';
mock.module('../page-context.ts', {
  namedExports: {
    usePublishAssistantContext: publishContext,
    useAssistantPageContext: () => ({
      context,
      openRequest,
      clearExcerpt: noop
    })
  }
});
mock.module('../../full-markdown/index.tsx', {
  defaultExport: ({ content }: any) => h('div', null, content)
});
mock.module('../../../pages/playground/components/upload-img.tsx', {
  defaultExport: ({ handleUpdateImgList }: any) => {
    const onClick = () => handleUpdateImgList([{ dataUrl: image }]);
    return h(
      Fragment,
      null,
      h('button', { onClick }, 'upload'),
      h('input', { type: 'file', onClick })
    );
  }
});
mock.module('@gpustack/core-ui/json-editor', {
  namedExports: {
    JsonEditor: ({ value, onChange }: any) =>
      h('textarea', {
        value,
        onInput: (event: any) => onChange(event.target.value),
        onChange: noop
      })
  }
});
mock.module('@gpustack/core-ui/yaml-editor', {
  namedExports: { preloadYamlEditor: mock.fn() }
});
mock.module(new URL('../tool-activity.module.less', import.meta.url).href, {
  defaultExport: {}
});
mock.module(new URL('../action-card.module.less', import.meta.url).href, {
  defaultExport: {}
});
mock.module(new URL('../index.module.less', import.meta.url).href, {
  defaultExport: {}
});
mock.module('@ant-design/icons', {
  namedExports: {
    CheckCircleOutlined: (props: object) => h('span', props),
    CheckOutlined: () => h('span', { 'data-testid': 'selected-model-check' }),
    CloseCircleOutlined: (props: object) => h('span', props),
    CloseOutlined: noop,
    PaperClipOutlined: noop,
    MinusCircleOutlined: noop,
    PlusOutlined: noop,
    RightOutlined: noop,
    DownOutlined: noop,
    RobotOutlined: noop,
    SearchOutlined: noop,
    SendOutlined: noop,
    SettingOutlined: noop,
    StopOutlined: noop
  }
});
type WatchConfig = {
  url: string;
  params?: { id: number };
  handler: (events: { type: number; data: any }[]) => void;
  beforeReconnect: () => Promise<void>;
};
const watches: (WatchConfig & { cancel: ReturnType<typeof mock.fn> })[] = [];
const initializeScroller = mock.fn();

mock.module('@gpustack/core-ui', {
  namedExports: {
    BaseSelect: ({ value, options, onChange, 'aria-label': label }: any) =>
      h(
        'select',
        {
          value: value ?? '',
          'aria-label': label,
          onChange: (event: any) => onChange(event.target.value)
        },
        h('option', { value: '' }),
        options
          .flatMap((option: any) => option.options ?? [option])
          .map(({ label, value }: any) =>
            h('option', { key: value, value }, label)
          )
      ),
    CollapsePanel: ({ items, activeKey, onChange }: any) =>
      h(
        Fragment,
        null,
        items.map((item: any) => {
          const open = activeKey?.includes(item.key) ?? false;
          return h(
            'details',
            { key: item.key, open },
            h(
              'summary',
              {
                onClick: (event: any) => {
                  event.preventDefault();
                  onChange?.(open ? [] : [item.key]);
                }
              },
              item.label
            ),
            open && item.children
          );
        })
      ),
    CopyButton: noop,
    IconFont: noop,
    OverlayScroller: container,
    StatusDot: ({ statusValue }: any) => h('span', null, statusValue?.text),
    TextAttribute: container,
    useOverlayScroller: () => ({ initialize: initializeScroller }),
    useChunkRequest: () => ({
      setChunkRequest: (config: WatchConfig) => {
        const cancel = mock.fn();
        watches.push({ ...config, cancel });
        return { current: { cancel } };
      }
    }),
    useBodyScroll: () => ({
      saveScrollHeight: noop,
      restoreScrollHeight: noop
    }),
    GSDrawer: ({ open, title, children, footer, mask, size, zIndex }: any) =>
      open
        ? h(
            'aside',
            {
              'data-mask': String(mask),
              'data-drawer-size': String(size),
              'data-z-index': zIndex
            },
            title,
            children,
            footer
          )
        : null
  }
});
mock.module('../../../pages/profile/components/setting-row.tsx', {
  namedExports: {
    SettingRow: ({ children, extra }: any) =>
      h('section', null, children, extra),
    SettingDivider: noop
  }
});
const interactionMessages = Object.fromEntries(
  Object.entries(
    (assistantMessages as any).default ?? assistantMessages
  ).filter(
    ([id]) =>
      id.startsWith('assistant.tools.') ||
      id.startsWith('assistant.questions.') ||
      id.startsWith('assistant.benchmark.') ||
      id.startsWith('assistant.mention.prompt.') ||
      id === 'assistant.quickStart.deploy.prompt' ||
      id === 'assistant.progress.readyCount' ||
      id === 'assistant.logSource'
  )
);
const navigate = mock.fn();
mock.module('@umijs/max', {
  namedExports: {
    request,
    useModel: () => ({
      initialState: { currentUser: { id: assistantUserId } }
    }),
    useIntl: () => ({
      locale: 'zh-CN',
      formatList: (values: string[]) => values.join('、'),
      messages: interactionMessages,
      formatMessage: (
        { id }: { id: string },
        values?: Record<string, number>
      ) =>
        (interactionMessages[id] ?? id).replace(/\{(\w+)\}/g, (match, key) =>
          values?.[key] == null ? match : String(values[key])
        )
    }),
    useLocation: () => ({
      pathname: currentPath,
      search: '?id=7'
    }),
    useAccess: () => ({ canSeeOrgAdmin }),
    useNavigate: () => navigate,
    Link: ({ to, onClick, children }: any) =>
      h('a', { href: to, onClick }, children)
  }
});
mock.module('re-resizable', {
  namedExports: {
    Resizable: ({ children, size, enable, handleStyles, style }: any) =>
      h(
        'div',
        {
          'data-panel-width': size.width,
          'data-resizable': enable.left ? 'yes' : 'no',
          style,
          'data-handle-z-index': handleStyles?.left?.zIndex
        },
        children
      )
  }
});
mock.module('antd', {
  namedExports: {
    Button: button,
    Tooltip: ({ children }: any) => children,
    Image: ({ src }: any) => h('img', { src }),
    Tag: ({ children, closable, onClose }: any) =>
      h(
        'span',
        null,
        children,
        closable &&
          h('button', { 'aria-label': 'remove tag', onClick: onClose })
      ),
    Card: ({ title, extra, children }: any) =>
      h('article', null, h('header', null, title, extra), children),
    Row: ({ children }: any) => h('div', { 'data-grid': true }, children),
    Col: ({ children }: any) => h('div', { 'data-grid-cell': true }, children),
    Descriptions: Object.assign(container, {
      Item: ({ label, children }: any) => h('div', null, label, children)
    }),
    Flex: forwardRef<HTMLDivElement, { children?: ReactNode; role?: string }>(
      ({ children, id, role, onScroll, 'aria-label': label }: any, ref) =>
        h(
          'div',
          {
            ref,
            id,
            role,
            'aria-label': label,
            onScroll,
            'data-chat-scroll': onScroll ? true : undefined
          },
          children
        )
    ),
    Input: Object.assign(
      ({ type, value, onChange, 'aria-label': label }: any) =>
        h('input', {
          type,
          value,
          'aria-label': label,
          onInput: onChange,
          onChange: noop
        }),
      {
        TextArea: forwardRef(
          (
            {
              value,
              disabled,
              onChange,
              onPressEnter,
              onKeyDown,
              onFocus,
              onBlur,
              onPaste,
              'aria-label': label,
              'aria-activedescendant': active,
              'aria-controls': controls
            }: any,
            ref
          ) => {
            const area = useRef<HTMLTextAreaElement>(null);
            useImperativeHandle(
              ref,
              () => ({
                focus: () => area.current?.focus(),
                resizableTextArea: { textArea: area.current }
              }),
              []
            );
            return h('textarea', {
              ref: area,
              value,
              disabled,
              onFocus,
              onBlur,
              onPaste,
              'aria-label': label,
              'aria-activedescendant': active,
              'aria-controls': controls,
              onInput: onChange,
              onChange: noop,
              onKeyDown: (event) => {
                if (event.key === 'Enter') onPressEnter?.(event);
                onKeyDown?.(event);
              }
            });
          }
        )
      }
    ),
    InputNumber: ({
      value,
      onInput,
      disabled,
      'aria-label': label,
      'aria-invalid': invalid
    }: any) =>
      h('input', {
        value: value ?? '',
        disabled,
        'aria-label': label,
        'aria-invalid': invalid,
        onInput: (event: any) => onInput(event.target.value),
        onChange: noop
      }),
    Popover: ({ open, onOpenChange, content, children }: any) =>
      h(
        Fragment,
        null,
        onOpenChange
          ? cloneElement(children, {
              onClick: () => {
                if (content) onOpenChange(!open);
              }
            })
          : children,
        open && content
      ),
    Dropdown: ({ menu, children }: any) => {
      const [open, setOpen] = useState(false);
      return h(
        Fragment,
        null,
        h(children.type, { ...children.props, onClick: () => setOpen(!open) }),
        open &&
          h(
            'div',
            { role: 'menu' },
            menu.items.map((item: any) =>
              h(
                'button',
                {
                  key: item.key,
                  'data-menu-key': item.key,
                  disabled: item.disabled,
                  'aria-pressed': menu.selectedKeys?.includes(item.key),
                  onClick: () => {
                    menu.onClick({ key: item.key });
                    setOpen(false);
                  }
                },
                item.label
              )
            )
          )
      );
    },
    Modal: ({
      open,
      title,
      children,
      onOk,
      onCancel,
      okText,
      cancelText,
      okButtonProps
    }: any) =>
      open
        ? h(
            'section',
            { role: 'dialog' },
            title,
            children,
            h(button, { onClick: onCancel }, cancelText || 'Cancel'),
            h(
              button,
              { onClick: onOk, disabled: okButtonProps?.disabled },
              okText || 'OK'
            )
          )
        : null,
    Spin: () => h('span', { 'data-spin': true }),
    Typography: {
      Text: ({ id, children, role, code }: any) =>
        h(code ? 'code' : 'span', { id, role }, children)
    },
    Alert: ({ type, title, description, action }: any) =>
      h(
        'div',
        { role: type === 'error' ? 'alert' : 'status', 'data-type': type },
        title,
        description,
        action
      )
  }
});

const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
Object.defineProperties(globalThis, {
  window: { configurable: true, value: dom.window },
  document: { configurable: true, value: dom.window.document },
  navigator: { configurable: true, value: dom.window.navigator },
  IS_REACT_ACT_ENVIRONMENT: { configurable: true, value: true }
});
mock.module('@gpustack/core-ui/utils', {
  namedExports: {
    nsLocal: {
      get: (key: string) => window.localStorage.getItem(key),
      set: (key: string, value: string) =>
        window.localStorage.setItem(key, value)
    },
    nsLocalJSONStorage: createJSONStorage(() => window.localStorage),
    nsSession: { get: (key: string) => window.sessionStorage.getItem(key) }
  }
});
const { createRoot } = await import('react-dom/client');
const chatRequests: { data: any; signal?: AbortSignal }[] = [];
const encode = (type: string, data: unknown) =>
  new TextEncoder().encode(`data: ${JSON.stringify({ type, data })}\n\n`);
let startStream:
  | ((controller: ReadableStreamDefaultController<Uint8Array>) => void)
  | undefined;
const streamFetch = mock.method(globalThis, 'fetch', async (url, init) => {
  assert.equal(url, '/v2/assistant/chat/stream');
  chatRequests.push({
    data: JSON.parse(init?.body as string),
    signal: init?.signal ?? undefined
  });
  const response = chatResponse;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      startStream?.(controller);
      init?.signal?.addEventListener(
        'abort',
        () => {
          cancelled = true;
          controller.error(new Error('Aborted'));
        },
        { once: true }
      );
      response.then(
        (reply) => {
          if (cancelled) return;
          controller.enqueue(encode('done', reply));
          controller.close();
        },
        (error) => {
          if (cancelled) return;
          controller.enqueue(
            encode('error', error.response?.data?.message ?? error.message)
          );
          controller.close();
        }
      );
    },
    cancel() {
      cancelled = true;
    }
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream' }
  });
});
after(() => streamFetch.mock.restore());
after(() => dom.window.close());

const { default: Assistant, updateToolSteps } = await import('../index.tsx');
const {
  DEFAULT_TOOL_ROUNDS,
  MAX_TOOL_ROUNDS,
  createAssistantBenchmark,
  isToolRounds,
  pickDefaultAssistantModel,
  sendAssistantChat
} = await import('../api.ts');
const { describeDeployment, operationChanged } =
  await import('../deployment-observation.ts');
const { restartSavedModel } = await import('../model-action.ts');
const { default: ModelActionCard } = await import('../model-action-card.tsx');
const { nsLocal } = await import('@gpustack/core-ui/utils');
const scope = JSON.stringify([1, null]);
const { subscribeModelChanges } =
  await import('../../../pages/llmodels/model-changes.ts');

const question = '帮我部署 Qwen 模型';
const payload = {
  name: 'qwen',
  cluster_id: 3,
  source: 'huggingface',
  huggingface_repo_id: 'Qwen/Qwen3-0.6B',
  backend: 'vLLM',
  backend_parameters: ['--max-model-len=2048']
};
const reply: AssistantReply = {
  message: '建议用 vLLM 部署。<script>unsafe()</script>',
  actions: [
    {
      type: 'deploy_model',
      title: '部署 Qwen',
      description: '使用现有集群',
      payload
    },
    { type: 'other_action', title: '未知操作', description: '', payload } as any
  ],
  sources: [{ name: 'GPU 资源', summary: '1 张可用 GPU' }]
};
let chatResponse: Promise<AssistantReply>;
let createResponse: Promise<{ id: number }>;
const benchmarkAction: BenchmarkAction = {
  type: 'create_benchmark',
  title: 'Proposed benchmark',
  description: 'Run a small benchmark.',
  model_id: 7,
  model_name: 'qwen',
  payload: {
    name: 'qwen-test',
    cluster_id: 3,
    model_id: 7,
    model_instance_name: null,
    target_mode: 'route',
    profile: 'Custom',
    dataset_name: 'Random',
    dataset_input_tokens: 512,
    dataset_output_tokens: 128,
    request_rate: 4,
    total_requests: 20,
    description: 'Baseline run',
    route_name: 'qwen'
  }
};
const benchmarkReply: AssistantReply = {
  message: 'Review this benchmark proposal.',
  actions: [benchmarkAction],
  sources: []
};
const createdBenchmark = { id: 51, name: 'Qwen / baseline & smoke' };
let benchmarkResponse: Promise<typeof createdBenchmark>;

const mount = async (
  t: TestContext,
  storedRounds?: number | null,
  model: AssistantModel | null = savedModel,
  openOnMount = true
) => {
  dom.window.localStorage.clear();
  if (model) nsLocal.set('assistantModels', JSON.stringify({ [scope]: model }));
  if (storedRounds !== undefined) {
    nsLocal.set(
      'assistantToolRounds',
      JSON.stringify({ [scope]: storedRounds })
    );
  }
  context = { path: '/models/deployments/detail', model_id: 7 };
  request.mock.resetCalls();
  initializeScroller.mock.resetCalls();
  navigate.mock.resetCalls();
  chatRequests.length = 0;
  startStream = undefined;
  modelFetch.mock.resetCalls();
  instanceFetch.mock.resetCalls();
  observedModel = { replicas: 1, ready_replicas: 0 };
  observedInstances = [];
  deletionStatus = 200;
  modelMissing = false;
  modelReplicas = 1;
  modelVersion = undefined;
  savedFingerprint = undefined;
  failSave = false;
  failResume = false;
  failModelList = false;
  pendingModelList = undefined;
  assistantModels = {
    deployments: [savedModel],
    providers: [
      {
        id: 2,
        name: 'Example Cloud',
        models: ['External-Qwen', 'External-GPT']
      },
      { id: 3, name: 'Another Cloud', models: ['External-GPT'] }
    ]
  };
  canSeeOrgAdmin = true;
  assistantUserId = 1;
  chatResponse = Promise.resolve(reply);
  createResponse = Promise.resolve({ id: 42 });
  benchmarkResponse = Promise.resolve(createdBenchmark);
  const root = createRoot(document.getElementById('root')!);
  const actionContainer = document.createElement('span');
  document.body.appendChild(actionContainer);
  const store = createStore();
  const render = (children: ReactNode) =>
    root.render(h(Provider, { store }, children));
  const renderAssistant = (target: HTMLElement | null = actionContainer) =>
    render(h(Assistant, { actionContainer: target }));
  t.after(async () => {
    await act(async () => root.unmount());
    actionContainer.remove();
  });
  await act(async () => renderAssistant());
  if (openOnMount) await act(async () => findButton('assistant.title').click());
  return { render, renderAssistant, actionContainer };
};

const findButton = (text: string) => {
  const button = Array.from(document.querySelectorAll('button')).find(
    (button) =>
      button.textContent === text || button.getAttribute('aria-label') === text
  );
  assert.ok(button, `Button ${text} should be visible`);
  return button;
};
const enterText = async (
  input: HTMLInputElement | HTMLTextAreaElement,
  text: string
) =>
  act(async () => {
    input.value = text;
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
const composer = () =>
  document.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="assistant.prompt"]'
  )!;
const submitQuestion = async () => {
  await enterText(composer(), question);
  await act(async () => findButton('assistant.send').click());
};
const expandInstanceDetails = async () => {
  const summary = [
    ...document.querySelectorAll('article details > summary')
  ].find((node) => node.textContent === 'assistant.progress.instances');
  assert.ok(summary);
  await act(async () => (summary as HTMLElement).click());
};
const callsTo = (url: string) =>
  url === '/assistant/chat'
    ? chatRequests
    : request.mock.calls
        .filter((call) => call.arguments[0] === url)
        .map((call) => call.arguments[1]);

test('shows the assistant model, submits Chinese text with page context, and renders the reply and sources', async (t) => {
  await mount(t);
  const pendingReply = Promise.withResolvers<AssistantReply>();
  chatResponse = pendingReply.promise;
  assert.match(document.body.textContent!, /Qwen3-0\.6B/);
  await submitQuestion();
  assert.equal(
    document.querySelector('[role="status"]')?.textContent,
    'assistant.waiting'
  );
  const [chat] = callsTo('/assistant/chat') as any[];
  assert.deepEqual(chat.data, {
    messages: [{ role: 'user', content: question }],
    context: { path: '/models/deployments/detail', model_id: 7 },
    max_tool_rounds: 30,
    context_messages: 10,
    selection: savedModel,
    mode: 'auto',
    locale: 'zh-CN'
  });

  await act(async () => pendingReply.resolve(reply));
  assert.ok(document.body.textContent!.includes(reply.message));
  assert.equal(document.querySelector('script'), null);
  assert.match(document.body.textContent!, /GPU 资源 · 1 张可用 GPU/);
  assert.doesNotMatch(document.body.textContent!, /未知操作/);
  assert.match(
    document.body.textContent!,
    /Production · #3 · vLLM.*assistant\.action\.rawConfig/
  );
  assert.equal(callsTo('/models').length, 0);
});

test('keeps only the active Playground tab and selected model names in page context', async () => {
  const { default: usePlaygroundAssistantContext } =
    await import('../../../pages/playground/hooks/use-assistant-context');
  currentPath = '/playground/text-to-image';
  try {
    const name = 'Long model ' + 'x'.repeat(160);
    usePlaygroundAssistantContext('text-to-image', 'compare', [
      '',
      name,
      name,
      'other'
    ]);
    const joined = (name + ', other').slice(0, 160);
    assert.deepEqual(publishContext.mock.calls.at(-1)?.arguments[0], {
      resource: 'playground',
      name: joined,
      tab: 'compare',
      selected: joined
    });
    usePlaygroundAssistantContext('text-to-image', 'images', [
      'model',
      'model'
    ]);
    assert.deepEqual(publishContext.mock.calls.at(-1)?.arguments[0], {
      resource: 'playground',
      name: 'model',
      tab: 'images'
    });
    usePlaygroundAssistantContext('text-to-image', 'images', []);
    assert.equal(publishContext.mock.calls.at(-1)?.arguments[0], undefined);
    usePlaygroundAssistantContext(
      'text-to-image',
      'images',
      'hidden tab',
      false
    );
    assert.equal(publishContext.mock.calls.at(-1)?.arguments[0], undefined);
    currentPath = '/playground/speech';
    usePlaygroundAssistantContext('text-to-image', 'images', 'cached route');
    assert.equal(publishContext.mock.calls.at(-1)?.arguments[0], undefined);
  } finally {
    currentPath = '/models/deployments/detail';
  }
});

for (const page of [
  {
    path: '/models/benchmark/detail',
    resource: 'benchmark',
    resource_id: 51,
    name: 'Baseline throughput',
    tab: 'summary'
  },
  {
    path: '/playground/chat',
    resource: 'playground',
    name: 'Qwen, Mistral',
    selected: 'Qwen, Mistral',
    tab: 'compare'
  }
] as const) {
  test(`shows and dismisses the ${page.resource} context pill`, async (t) => {
    const { renderAssistant } = await mount(t);
    context = page;
    await act(async () => renderAssistant());
    const close = findButton('remove tag');
    assert.equal(
      close.parentElement?.textContent,
      `${page.name} · ${page.tab}`
    );
    await act(async () => close.click());
    assert.equal(document.querySelector('[aria-label="remove tag"]'), null);
    await submitQuestion();
    assert.deepEqual(chatRequests.at(-1)?.data.context, { path: page.path });
  });
}

test('shows the full proposal once and preserves unrelated card descriptions', async (t) => {
  await mount(t);
  const message =
    '选型依据：支持长上下文。\n\n显存预计 12 GiB。\n\n注意：模型尚未下载。';
  chatResponse = Promise.resolve({
    ...reply,
    message,
    actions: [
      {
        type: 'deploy_model',
        title: '部署 Qwen',
        description: `使用现有集群\n\n${message}`,
        payload
      },
      {
        type: 'deploy_model',
        title: '其他部署',
        description: '使用其他集群\n保留原有配置',
        payload
      }
    ]
  });
  await submitQuestion();
  assert.equal(document.body.textContent!.split(message).length - 1, 1);
  const [matchingCard, otherCard] = document.querySelectorAll('article');
  assert.match(matchingCard.textContent!, /使用现有集群/);
  assert.ok(!matchingCard.textContent!.includes(message));
  assert.ok(otherCard.textContent!.includes('使用其他集群\n保留原有配置'));
});

test('uses the confirmation prompt when a proposal has no message', async (t) => {
  await mount(t);
  chatResponse = Promise.resolve({ ...reply, message: '  ' });
  await submitQuestion();
  assert.match(document.body.textContent!, /assistant.confirmationRequired/);
});

test('keeps a failed chat prompt available for retry and shows the error', async (t) => {
  await mount(t);
  const pendingReply = Promise.withResolvers<AssistantReply>();
  chatResponse = pendingReply.promise;
  await submitQuestion();
  await act(async () =>
    pendingReply.reject({
      isAxiosError: true,
      response: { data: { message: '助手暂不可用' } }
    })
  );
  assert.equal(
    document.querySelector('[role="alert"]')?.textContent,
    '助手暂不可用assistant.composer.retry'
  );
  assert.equal(composer().value, question);
  assert.equal(callsTo('/assistant/chat').length, 1);
  assert.equal(callsTo('/models').length, 0);
});

test('creates one deployment after confirmation and links to its real detail route', async (t) => {
  await mount(t);
  const versionedPayload = { ...payload, backend_version: '0.33.0' };
  chatResponse = Promise.resolve({
    ...reply,
    actions: [{ ...reply.actions[0], payload: versionedPayload }]
  });
  await submitQuestion();
  assert.equal(callsTo('/models').length, 0);
  assert.match(
    document.body.textContent!,
    /Qwen\/Qwen3-0\.6B.*#3.*vLLM 0\.33\.0[\s\S]*--max-model-len=2048/
  );
  assert.match(
    document.querySelector('article header')?.textContent ?? '',
    /assistant.action.pending/
  );
  assert.doesNotMatch(
    document.querySelector('article')?.textContent ?? '',
    /models\.form\.roles\./
  );
  const pendingCreate = Promise.withResolvers<{ id: number }>();
  createResponse = pendingCreate.promise;
  await act(async () => {
    const confirm = findButton('assistant.deploy.confirm');
    confirm.click();
    confirm.click();
  });
  assert.deepEqual(callsTo('/models'), [
    { method: 'POST', data: versionedPayload, skipErrorHandler: true }
  ]);
  await act(async () => pendingCreate.resolve({ id: 42 }));
  assert.equal(
    document.querySelector('a[href*="id=42"]')?.getAttribute('href'),
    '/models/deployments/detail?id=42'
  );
  assert.equal(
    document.querySelector('a[href*="id=42"]')?.textContent,
    'assistant.deploy.view'
  );
  assert.ok(
    ![...document.querySelectorAll('button')].some(
      (button) => button.textContent === 'assistant.deploy.confirm'
    )
  );
  assert.equal(callsTo('/models').length, 1);
});

test('keeps the PD deployment summary, parameters, impact, raw configuration and confirmation in order', async (t) => {
  await mount(t);
  chatResponse = Promise.resolve({
    ...reply,
    actions: [
      {
        ...reply.actions[0],
        payload: {
          ...payload,
          disaggregation: { mode: 'custom' },
          roles: [
            {
              name: 'decode',
              replicas: 2,
              gpu_type_selector: { type: 'a100-pool' }
            },
            {
              name: 'prefill',
              replicas: 1,
              gpu_selector: { gpus_per_replica: 2 }
            },
            {
              name: 'router',
              replicas: 1,
              resources: { cpu: 1 },
              env: { ROUTER_TOKEN: 'masked-fixture' }
            }
          ]
        }
      }
    ]
  });
  await submitQuestion();
  const card = document.querySelector('article')!;
  const cells = card.querySelectorAll('[data-grid-cell]');
  assert.equal(cells.length, 3);
  assert.match(
    cells[0].textContent!,
    /models.form.roles.router.*models.form.roles.resources.cpu 1/
  );
  assert.match(
    cells[1].textContent!,
    /models.form.roles.prefill.*models.form.gpuCount 2/
  );
  assert.match(
    cells[2].textContent!,
    /models.form.roles.decode.*models.form.replicas 2.*a100-pool/
  );
  const impact = card.querySelector('[data-type="info"]')!;
  const parameter = [...card.querySelectorAll('code')].find(
    (code) => code.textContent === '--max-model-len=2048'
  )!;
  const raw = card.querySelector('details')!;
  assert.ok(
    impact.compareDocumentPosition(parameter) &
      dom.window.Node.DOCUMENT_POSITION_FOLLOWING
  );
  assert.ok(
    parameter.compareDocumentPosition(raw) &
      dom.window.Node.DOCUMENT_POSITION_FOLLOWING
  );
  assert.equal(raw.open, false);
  assert.equal(raw.querySelector('details'), null);
  await act(async () => raw.querySelector('summary')!.click());
  assert.equal(raw.open, true);
  assert.match(raw.querySelector('textarea')!.value, /ROUTER_TOKEN.*••••••/);
  assert.doesNotMatch(card.textContent!, /masked-fixture/);
  const buttons = card.querySelectorAll('footer button');
  assert.equal(buttons.length, 3);
  assert.ok(
    [...buttons].every(
      (button) => button.getAttribute('data-button-size') === 'large'
    )
  );
  assert.equal(buttons[2].getAttribute('data-button-type'), 'primary');
  assert.equal(callsTo('/models').length, 0);
});

test('shows a deployment error and only retries after another confirmation', async (t) => {
  await mount(t);
  await submitQuestion();
  const pendingCreate = Promise.withResolvers<{ id: number }>();
  createResponse = pendingCreate.promise;
  await act(async () => findButton('assistant.deploy.confirm').click());
  await act(async () =>
    pendingCreate.reject({
      isAxiosError: true,
      response: { data: { detail: [{ msg: '集群资源不足' }] } }
    })
  );
  assert.equal(
    document.querySelector('[role="alert"]')?.textContent,
    '集群资源不足'
  );
  assert.equal(callsTo('/models').length, 1);
  createResponse = Promise.resolve({ id: 42 });
  await act(async () => findButton('assistant.deploy.confirm').click());
  assert.equal(callsTo('/models').length, 2);
  assert.equal(document.querySelector('[role="alert"]'), null);
});

test('preserves a benchmark proposal from SSE and posts its full payload', async (t) => {
  await mount(t);
  chatResponse = Promise.resolve(benchmarkReply);
  const result = await sendAssistantChat(
    [{ role: 'user', content: 'Benchmark qwen' }],
    context,
    savedModel,
    20,
    10,
    new AbortController().signal,
    noop
  );
  assert.deepEqual(result.actions, [benchmarkAction]);
  const [action] = result.actions;
  assert.equal(action.type, 'create_benchmark');
  assert.deepEqual(
    await createAssistantBenchmark(action.payload),
    createdBenchmark
  );
  assert.deepEqual(callsTo('/benchmarks'), [
    { method: 'POST', data: benchmarkAction.payload, skipErrorHandler: true }
  ]);
});

test('confirms a benchmark only once, shows its detail link and includes the submitted receipt', async (t) => {
  await mount(t);
  chatResponse = Promise.resolve(benchmarkReply);
  await submitQuestion();
  const proposal = document.querySelector('article')?.textContent ?? '';
  assert.match(proposal, /qwen#7.*qwen-test.*Custom.*route/);
  assert.match(
    proposal,
    /4 req\/s.*20 requests.*Random \(512 in \/ 128 out\).*Baseline run/
  );
  assert.equal(callsTo('/benchmarks').length, 0);

  const pendingBenchmark = Promise.withResolvers<typeof createdBenchmark>();
  benchmarkResponse = pendingBenchmark.promise;
  await act(async () => {
    const confirm = findButton('Create benchmark');
    confirm.click();
    confirm.click();
    findButton('assistant.action.cancel').click();
  });
  assert.equal(callsTo('/benchmarks').length, 1);
  assert.ok(findButton('assistant.action.cancel').disabled);
  assert.equal(document.querySelector('[data-type="success"]'), null);

  await act(async () => pendingBenchmark.resolve(createdBenchmark));
  assert.match(document.body.textContent!, /Benchmark created/);
  assert.match(document.body.textContent!, /check progress and results/);
  const link = document.querySelector('a[href^="/models/benchmark/detail"]');
  assert.equal(link?.textContent, 'View benchmark');
  assert.equal(
    link.getAttribute('href'),
    '/models/benchmark/detail?id=51&name=Qwen%20%2F%20baseline%20%26%20smoke'
  );
  assert.ok(
    ![...document.querySelectorAll('button')].some(
      (button) => button.textContent === 'Create benchmark'
    )
  );
  await submitQuestion();
  assert.deepEqual(
    chatRequests
      .at(-1)
      ?.data.messages.flatMap(({ receipt }: { receipt?: unknown }) =>
        receipt ? [receipt] : []
      ),
    [{ model_id: 7, operation: 'create_benchmark', state: 'submitted' }]
  );
});

test('cancels a benchmark without posting and includes the cancelled receipt', async (t) => {
  await mount(t);
  chatResponse = Promise.resolve(benchmarkReply);
  await submitQuestion();
  await act(async () => findButton('assistant.action.cancel').click());
  assert.equal(callsTo('/benchmarks').length, 0);
  assert.equal(
    document.querySelector('article header [role="status"]')?.textContent,
    'assistant.action.cancelled'
  );
  assert.ok(
    ![...document.querySelectorAll('button')].some(
      (button) => button.textContent === 'Create benchmark'
    )
  );
  await submitQuestion();
  assert.deepEqual(chatRequests.at(-1)?.data.messages[2].receipt, {
    model_id: 7,
    operation: 'create_benchmark',
    state: 'cancelled'
  });
});

test('shows a benchmark request error and retries on confirmation', async (t) => {
  await mount(t);
  chatResponse = Promise.resolve(benchmarkReply);
  await submitQuestion();
  const pendingBenchmark = Promise.withResolvers<typeof createdBenchmark>();
  benchmarkResponse = pendingBenchmark.promise;
  await act(async () => findButton('Create benchmark').click());
  await act(async () =>
    pendingBenchmark.reject({
      isAxiosError: true,
      response: { data: { message: 'Target is unavailable' } }
    })
  );
  assert.equal(
    document.querySelector('[role="alert"]')?.textContent,
    'Target is unavailable'
  );
  assert.equal(callsTo('/benchmarks').length, 1);
  benchmarkResponse = Promise.resolve(createdBenchmark);
  await act(async () => findButton('Create benchmark').click());
  assert.equal(callsTo('/benchmarks').length, 2);
  assert.equal(document.querySelector('[role="alert"]'), null);
});

test('shows the benchmark proposal without write actions to non-admin users', async (t) => {
  await mount(t);
  canSeeOrgAdmin = false;
  chatResponse = Promise.resolve(benchmarkReply);
  await submitQuestion();
  assert.match(
    document.querySelector('article')?.textContent ?? '',
    /qwen-test/
  );
  assert.ok(
    ![...document.querySelectorAll('button')].some((button) =>
      ['Create benchmark', 'assistant.action.cancel'].includes(
        button.textContent ?? ''
      )
    )
  );
  assert.equal(callsTo('/benchmarks').length, 0);
});

const openComposerPicker = async () => {
  const trigger = document.querySelector<HTMLButtonElement>(
    'button[aria-haspopup="dialog"]'
  );
  assert.ok(trigger);
  await act(async () => trigger.click());
  return trigger;
};

const quickStarts = ['auto', 'deploy', 'optimize', 'troubleshoot'].map(
  (mode) => `assistant.quickStart.${mode}.label`
);
const chatBody = () => document.querySelector('[data-chat-scroll]')!;
const modelPickerTrigger = () =>
  document.querySelector('button[aria-haspopup="dialog"]');
const storedSelection = () =>
  JSON.parse(dom.window.localStorage.getItem('assistantModels') ?? '{}')[scope];

test('chooses the first deployment, then the first model from the first non-empty provider', () => {
  const providers = [
    { id: 1, name: 'Empty', models: [] },
    { id: 2, name: 'Example Cloud', models: ['External-Qwen', 'External-GPT'] },
    { id: 3, name: 'Another Cloud', models: ['External-GPT'] }
  ];
  const deployments = [savedModel, { ...savedModel, model_id: 8 }];
  assert.deepEqual(
    pickDefaultAssistantModel({ deployments, providers }),
    savedModel
  );
  assert.deepEqual(pickDefaultAssistantModel({ deployments: [], providers }), {
    source: 'provider',
    provider_id: 2,
    model: 'External-Qwen'
  });
  assert.equal(
    pickDefaultAssistantModel({ deployments: [], providers: [] }),
    undefined
  );
});

test('loads a default only on open and persists it for the composer and quick starts', async (t) => {
  await mount(t, undefined, null, false);
  assert.equal(callsTo('/assistant/models').length, 0);
  const pending = Promise.withResolvers<AssistantModels>();
  pendingModelList = pending.promise;
  await act(async () => findButton('assistant.title').click());
  assert.equal(callsTo('/assistant/models').length, 1);
  assert.ok(chatBody().querySelector('[data-spin]'));
  assert.doesNotMatch(chatBody().textContent!, /assistant.onboarding.title/);
  for (const label of quickStarts)
    assert.ok(!chatBody().textContent!.includes(label));
  await submitQuestion();
  const input = composer();
  await act(async () => {
    const enter = new dom.window.KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true
    });
    assert.equal(input.dispatchEvent(enter), false);
    findButton('upload').click();
  });
  assert.equal(findButton('assistant.send').disabled, true);
  assert.equal(chatRequests.length, 0);
  assert.equal(callsTo('/assistant/config').length, 0);

  await act(async () => pending.resolve(assistantModels));
  assert.deepEqual(storedSelection(), savedModel);
  assert.equal(modelPickerTrigger()?.textContent, savedModel.model);
  assert.equal(chatBody().querySelector('[data-spin]'), null);
  assert.doesNotMatch(chatBody().textContent!, /assistant.onboarding.title/);
  for (const label of quickStarts)
    assert.equal(findButton(label).disabled, false);
  await act(async () => findButton('assistant.send').click());
  assert.deepEqual(chatRequests[0].data.selection, savedModel);
});

test('validates a saved selection on open and keeps it when available', async (t) => {
  const model = {
    source: 'provider',
    provider_id: 3,
    model: 'External-GPT'
  } as const;
  await mount(t, undefined, model);
  assert.equal(callsTo('/assistant/models').length, 1);
  assert.equal(modelPickerTrigger()?.textContent, model.model);
  assert.equal(chatBody().querySelector('[data-spin]'), null);
  assert.deepEqual(storedSelection(), model);
});

test('blocks a deleted saved deployment and preserves the draft until reselected', async (t) => {
  await mount(t, undefined, savedModel, false);
  assistantModels = { deployments: [], providers: assistantModels.providers };
  const pending = Promise.withResolvers<AssistantModels>();
  pendingModelList = pending.promise;
  await act(async () => findButton('assistant.title').click());
  await submitQuestion();
  assert.equal(chatRequests.length, 0);

  await act(async () => pending.resolve(assistantModels));
  assert.equal(modelPickerTrigger()?.textContent, 'assistant.settings.choose');
  assert.match(document.body.textContent!, /assistant.settings.unavailable/);
  assert.deepEqual(storedSelection(), savedModel);
  await act(async () => findButton('assistant.send').click());
  assert.equal(chatRequests.length, 0);
  assert.equal(composer().value, question);

  pendingModelList = undefined;
  await openComposerPicker();
  await act(async () => findButton('External-Qwen').click());
  const replacement = {
    source: 'provider',
    provider_id: 2,
    model: 'External-Qwen'
  };
  assert.deepEqual(storedSelection(), replacement);
  assert.equal(composer().value, question);
  await act(async () => findButton('assistant.send').click());
  assert.deepEqual(chatRequests[0].data.selection, replacement);
});

test('invalidates a provider model on picker refresh even when another provider offers the same name', async (t) => {
  const model = {
    source: 'provider',
    provider_id: 3,
    model: 'External-GPT'
  } as const;
  await mount(t, undefined, model);
  assert.equal(modelPickerTrigger()?.textContent, model.model);
  assistantModels = {
    ...assistantModels,
    providers: assistantModels.providers.filter((provider) => provider.id !== 3)
  };
  await openComposerPicker();
  assert.equal(modelPickerTrigger()?.textContent, 'assistant.settings.choose');
  assert.equal(findButton(model.model).getAttribute('aria-pressed'), 'false');
  assert.deepEqual(storedSelection(), model);
  await submitQuestion();
  assert.equal(chatRequests.length, 0);
});

test('keeps a manual choice when an older model list resolves after a refresh', async (t) => {
  await mount(t, undefined, null, false);
  const pending = Promise.withResolvers<AssistantModels>();
  pendingModelList = pending.promise;
  await act(async () => findButton('assistant.title').click());
  const [firstRequest] = callsTo('/assistant/models') as {
    signal: AbortSignal;
  }[];
  pendingModelList = undefined;
  const trigger = await openComposerPicker();
  assert.ok(firstRequest.signal.aborted);
  await act(async () => {
    findButton('External-Qwen').click();
    pending.resolve(assistantModels);
  });
  assert.equal(trigger.textContent, 'External-Qwen');
  assert.deepEqual(storedSelection(), {
    source: 'provider',
    provider_id: 2,
    model: 'External-Qwen'
  });
});

test('aborts a stale default request on close and rechecks on open', async (t) => {
  await mount(t, undefined, null, false);
  const pending = Promise.withResolvers<AssistantModels>();
  pendingModelList = pending.promise;
  await act(async () => findButton('assistant.title').click());
  const [request] = callsTo('/assistant/models') as { signal: AbortSignal }[];
  await act(async () => findButton('assistant.close').click());
  assert.ok(request.signal.aborted);
  await act(async () => pending.resolve(assistantModels));
  assert.equal(storedSelection(), undefined);
  assert.equal(callsTo('/assistant/models').length, 1);
  pendingModelList = undefined;
  assistantModels = { deployments: [], providers: assistantModels.providers };
  await act(async () => findButton('assistant.title').click());
  assert.equal(callsTo('/assistant/models').length, 2);
  assert.equal(modelPickerTrigger()?.textContent, 'External-Qwen');
});

test('aborts the default request on scope change', async (t) => {
  const { renderAssistant } = await mount(t, undefined, null, false);
  const pending = Promise.withResolvers<AssistantModels>();
  pendingModelList = pending.promise;
  await act(async () => findButton('assistant.title').click());
  const [request] = callsTo('/assistant/models') as { signal: AbortSignal }[];
  assistantUserId = 2;
  await act(async () => renderAssistant());
  assert.equal(document.querySelector('aside'), null);
  assert.equal(callsTo('/assistant/models').length, 1);
  assert.ok(request.signal.aborted);
  await act(async () => pending.resolve(assistantModels));
  assert.equal(storedSelection(), undefined);
});

test('guides admins to model management when the list is empty and rechecks on return', async (t) => {
  await mount(t, undefined, null, false);
  assistantModels = { deployments: [], providers: [] };
  for (const [cta, path] of [
    ['deployModel', '/models/deployments'],
    ['addProvider', '/models/providers']
  ]) {
    await act(async () => findButton('assistant.title').click());
    assert.match(chatBody().textContent!, /assistant.onboarding.title/);
    assert.match(chatBody().textContent!, /assistant.onboarding.manage/);
    for (const label of quickStarts)
      assert.ok(!chatBody().textContent!.includes(label));
    assert.equal(
      findButton('assistant.onboarding.deployModel').dataset.buttonType,
      'primary'
    );
    await act(async () => findButton(`assistant.onboarding.${cta}`).click());
    assert.deepEqual(navigate.mock.calls.at(-1)?.arguments, [path]);
    assert.equal(document.querySelector('aside'), null);
  }
  assistantModels = { deployments: [savedModel], providers: [] };
  await act(async () => findButton('assistant.title').click());
  assert.equal(callsTo('/assistant/models').length, 3);
  assert.equal(modelPickerTrigger()?.textContent, savedModel.model);
});

test('asks non-admins to contact an administrator when the list is empty', async (t) => {
  const { renderAssistant } = await mount(t, undefined, null, false);
  canSeeOrgAdmin = false;
  assistantModels = { deployments: [], providers: [] };
  await act(async () => renderAssistant());
  await act(async () => findButton('assistant.title').click());
  assert.match(chatBody().textContent!, /assistant.onboarding.contactAdmin/);
  assert.doesNotMatch(
    chatBody().textContent!,
    /onboarding\.(deployModel|addProvider)/
  );
  assert.equal(chatBody().querySelector('a'), null);
});

test('shows a retryable load failure until an empty response is confirmed', async (t) => {
  await mount(t, undefined, null, false);
  failModelList = true;
  await act(async () => findButton('assistant.title').click());
  assert.match(
    chatBody().querySelector('[role="alert"]')!.textContent!,
    /assistant.settings.loadFailed/
  );
  assert.doesNotMatch(chatBody().textContent!, /assistant.onboarding.title/);
  failModelList = false;
  assistantModels = { deployments: [], providers: [] };
  await act(async () => findButton('assistant.composer.retry').click());
  assert.equal(callsTo('/assistant/models').length, 2);
  assert.equal(chatBody().querySelector('[role="alert"]'), null);
  assert.match(chatBody().textContent!, /assistant.onboarding.title/);
});

test('links the send button to the model requirement when a conversation already exists', async (t) => {
  await mount(t);
  await submitQuestion();
  assert.equal(chatRequests.length, 1);
  assistantModels = { deployments: [], providers: [] };
  await act(async () => {
    dom.window.localStorage.removeItem('assistantModels');
    dom.window.dispatchEvent(
      new dom.window.StorageEvent('storage', {
        key: 'assistantModels',
        storageArea: dom.window.localStorage
      })
    );
  });

  const send = findButton('assistant.send');
  assert.equal(send.disabled, true);
  const description = document.getElementById(
    send.getAttribute('aria-describedby') ?? ''
  );
  assert.equal(description?.textContent, 'assistant.composer.required');
  assert.doesNotMatch(document.body.textContent!, /assistant.onboarding.title/);
});

test('searches grouped models and keeps the draft and assistant settings in sync', async (t) => {
  await mount(t);
  const selection: AssistantModel = {
    source: 'provider',
    provider_id: 2,
    model: 'External-Qwen'
  };
  const draft = composer();
  await enterText(draft, question);
  const trigger = await openComposerPicker();
  const panel = document.querySelector('[role="dialog"]')!;
  assert.match(panel.textContent!, /assistant.composer.deployments/);
  assert.match(panel.textContent!, /assistant.composer.providers/);
  const selectedButton = panel.querySelector('button[aria-pressed=true]');
  assert.equal(selectedButton?.textContent, savedModel.model);
  assert.ok(
    selectedButton?.querySelector('[data-testid="selected-model-check"]')
  );

  const search = panel.querySelector('input')!;
  await enterText(search, '  eXamPle CLOUD  ');
  assert.match(
    panel.textContent!,
    /Example Cloud.*External-Qwen.*External-GPT/
  );
  assert.doesNotMatch(panel.textContent!, /Another Cloud|Qwen3-0.6B/);
  await enterText(search, 'external-qwen');
  assert.match(panel.textContent!, /Example Cloud.*External-Qwen/);
  assert.doesNotMatch(panel.textContent!, /External-GPT/);
  await enterText(search, 'unknown');
  assert.match(panel.textContent!, /assistant.composer.noMatches/);
  assert.equal(panel.querySelector('a'), null);
  await enterText(search, 'external-qwen');
  await act(async () => findButton('External-Qwen').click());

  assert.equal(document.querySelector('[role="dialog"]'), null);
  assert.match(trigger.textContent!, /External-Qwen/);
  assert.equal(draft.value, question);
  assert.deepEqual(
    JSON.parse(dom.window.localStorage.getItem('assistantModels')!)[scope],
    selection
  );
  await act(async () => findButton('assistant.settings.title').click());
  const model = document.querySelector<HTMLSelectElement>(
    'select[aria-label="assistant.settings.model"]'
  )!;
  assert.equal(model.value, JSON.stringify(['provider', 2, 'External-Qwen']));
  await act(async () => findButton('assistant.settings.test').click());
  assert.deepEqual(callsTo('/assistant/test'), [
    {
      method: 'POST',
      data: selection,
      signal: (callsTo('/assistant/test')[0] as any).signal,
      skipErrorHandler: true
    }
  ]);
  const rounds = document.querySelector<HTMLInputElement>(
    'input[aria-label="assistant.settings.rounds"]'
  )!;
  const messages = document.querySelector<HTMLInputElement>(
    'input[aria-label="assistant.settings.contextMessages"]'
  )!;
  assert.equal(rounds.value, '30');
  assert.equal(messages.value, '10');
  for (const invalid of ['', '0', '1.5']) {
    await enterText(rounds, invalid);
    assert.equal(findButton('common.button.save').disabled, true);
  }
  await enterText(rounds, '40');
  await enterText(messages, '101');
  assert.equal(findButton('common.button.save').disabled, true);
  await enterText(messages, '12');
  await act(async () => findButton('common.button.cancel').click());
  await act(async () => findButton('assistant.send').click());
  assert.deepEqual(chatRequests[0].data.selection, selection);
  assert.equal(chatRequests[0].data.max_tool_rounds, 30);
  assert.equal(chatRequests[0].data.context_messages, 10);

  const newModel: AssistantModel = {
    source: 'provider',
    provider_id: 4,
    model: 'New Model'
  };
  assistantModels = {
    ...assistantModels,
    providers: [
      ...assistantModels.providers,
      {
        id: newModel.provider_id,
        name: 'New Provider',
        models: [newModel.model]
      }
    ]
  };
  await act(async () => findButton('assistant.settings.title').click());
  const modelEdit = document.querySelector<HTMLSelectElement>(
    'select[aria-label="assistant.settings.model"]'
  )!;
  await act(async () => {
    modelEdit.value = JSON.stringify(['provider', 4, newModel.model]);
    modelEdit.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  });
  const roundEdit = document.querySelector<HTMLInputElement>(
    'input[aria-label="assistant.settings.rounds"]'
  )!;
  await enterText(roundEdit, '40');
  await act(async () => findButton('common.button.save').click());
  assert.equal(trigger.textContent, newModel.model);
  await submitQuestion();
  assert.deepEqual(chatRequests[1].data.selection, newModel);
  assert.equal(chatRequests[1].data.max_tool_rounds, 40);
  assert.ok(document.querySelector('aside'));
});

test('retries a failed model list and links to model management when the tenant has no models', async (t) => {
  await mount(t);
  failModelList = true;
  await openComposerPicker();
  const panel = document.querySelector('[role="dialog"]')!;
  assert.match(
    panel.querySelector('[role="alert"]')?.textContent ?? '',
    /assistant.settings.loadFailed/
  );
  assert.equal(callsTo('/assistant/models').length, 2);
  assert.deepEqual(storedSelection(), savedModel);
  assert.doesNotMatch(
    document.body.textContent!,
    /assistant.settings.unavailable/
  );

  failModelList = false;
  assistantModels = { deployments: [], providers: [] };
  await act(async () => findButton('assistant.composer.retry').click());
  assert.equal(callsTo('/assistant/models').length, 3);
  assert.match(panel.textContent!, /assistant.composer.noModels/);
  assert.deepEqual(
    Array.from(panel.querySelectorAll('a'), (link) =>
      link.getAttribute('href')
    ),
    ['/models/deployments', '/models/providers']
  );
});

const focusComposer = async () => {
  await act(async () =>
    composer().dispatchEvent(
      new dom.window.FocusEvent('focusin', { bubbles: true })
    )
  );
};
const composerKey = (key: string, options: KeyboardEventInit = {}) =>
  act(async () =>
    composer().dispatchEvent(
      new dom.window.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...options
      })
    )
  );
const chooseCommand = async (value: string) => {
  await focusComposer();
  await enterText(composer(), value);
  await composerKey('Enter');
};

const assertNoModeTag = () =>
  assert.doesNotMatch(document.body.textContent!, /assistant.composer.mode ·/);

test('opens slash mentions at the caret and ignores paths, URLs and division', async (t) => {
  await mount(t);
  await focusComposer();
  for (const literal of ['Qwen/Qwen3', '10/2', 'GB/s', 'https://', '/var/']) {
    await enterText(composer(), literal);
    assert.equal(document.querySelector('[role="listbox"]'), null, literal);
  }
  const draft = '帮我部署 /ocr 并检查显存';
  await act(async () => {
    const input = composer();
    input.value = draft;
    input.setSelectionRange(draft.indexOf(' 并'), draft.indexOf(' 并'));
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  assert.ok(document.querySelector('[role="listbox"]'));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 170)));
  assert.equal(
    (callsTo('/assistant/mentions').at(-1) as { params: { q: string } }).params
      .q,
    'ocr'
  );
  await composerKey('Enter');
  assert.equal(composer().value, '帮我部署  并检查显存');
  assert.equal(composer().selectionStart, '帮我部署 '.length);
  assert.ok(draftMention('catalog', 'PaddleOCR'));
  await act(async () => findButton('assistant.send').click());
  assert.equal(
    chatRequests[0].data.messages.at(-1).content,
    '帮我部署  并检查显存'
  );

  await enterText(composer(), '/var');
  assert.ok(document.querySelector('[role="listbox"]'));
  await enterText(composer(), '/var/');
  assert.equal(document.querySelector('[role="listbox"]'), null);
});

const slashMenu = () => document.querySelector('[role="listbox"]');
const menuOption = (key: string) =>
  slashMenu()!.querySelector<HTMLButtonElement>('[id$="-' + key + '"]')!;
const draftMention = (kind: string, name: string) =>
  [...document.querySelectorAll('button[aria-label="remove tag"]')].find(
    (button) =>
      button.parentElement?.textContent ===
      'assistant.mention.kind.' + kind + ' · ' + name
  );
const pickMention = async (key: string) => {
  await focusComposer();
  await enterText(composer(), '/');
  await act(async () => menuOption(key).click());
};

test('groups resources and attachments and supports arrows, Escape and IME', async (t) => {
  await mount(t);
  await focusComposer();
  await enterText(composer(), '/');
  assert.deepEqual(
    [...slashMenu()!.querySelectorAll('[role="group"]')].map((group) =>
      group.getAttribute('aria-label')
    ),
    [
      'assistant.mention.deployments',
      'assistant.mention.workers',
      'assistant.mention.catalog',
      'assistant.command.attachments'
    ]
  );
  assert.equal(slashMenu()!.querySelectorAll('[role="option"]').length, 7);
  assert.match(slashMenu()!.textContent!, /running · 1\/1/);
  assert.match(slashMenu()!.textContent!, /21\.4 GiB free/);
  assert.match(slashMenu()!.textContent!, /assistant.mention.fits/);
  assert.doesNotMatch(
    slashMenu()!.textContent!,
    /assistant.mode\.|assistant.composer.mode/
  );
  await composerKey('ArrowDown');
  assert.match(composer().getAttribute('aria-activedescendant')!, /-worker-3$/);
  await composerKey('Enter', { isComposing: true });
  assert.equal(composer().value, '/');
  await composerKey('ArrowUp');
  assert.match(
    composer().getAttribute('aria-activedescendant')!,
    /-deployment-7$/
  );
  await composerKey('Escape');
  assert.equal(slashMenu(), null);
  await composerKey('Enter', { shiftKey: true });
  assert.equal(chatRequests.length, 0);
  await composerKey('Enter');
  assert.equal(chatRequests[0].data.messages.at(-1).content, '/');
});

test('sends catalog and worker mentions alone, clears them for the turn and restores a failed draft', async (t) => {
  await mount(t);
  await pickMention('catalog-10');
  await pickMention('worker-3');
  await enterText(composer(), '/');
  assert.equal(menuOption('catalog-10'), null);
  await composerKey('Escape');
  await enterText(composer(), '');
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  assert.equal(findButton('assistant.send').disabled, false);
  await act(async () => findButton('assistant.send').click());
  const [sent] = chatRequests;
  assert.deepEqual(sent.data.mentions, [
    { kind: 'catalog', id: 10, name: 'PaddleOCR' },
    { kind: 'worker', id: 3, name: 'node-3' }
  ]);
  assert.equal(sent.data.mode, 'auto');
  assert.equal(sent.data.messages.at(-1).content, 'Deploy PaddleOCR on node-3');
  assert.equal(draftMention('catalog', 'PaddleOCR'), undefined);
  assert.match(
    document.body.textContent!,
    /assistant.mention.kind.catalog · PaddleOCR/
  );
  await act(async () => pending.reject(new Error('disconnected')));
  assert.equal(composer().value, '');
  assert.ok(draftMention('catalog', 'PaddleOCR'));
  assert.ok(draftMention('worker', 'node-3'));

  chatResponse = Promise.resolve(reply);
  await act(async () => findButton('assistant.composer.retry').click());
  assert.deepEqual(chatRequests[1].data.mentions, sent.data.mentions);
  assert.equal(draftMention('worker', 'node-3'), undefined);
  await submitQuestion();
  assert.equal(chatRequests[2].data.mentions, undefined);
});

test('uses the explicit mention for matching page context and caps the draft at three', async (t) => {
  await mount(t);
  context = {
    path: '/models/deployments/detail',
    resource: 'model',
    resource_id: 7,
    name: 'Page Qwen'
  };
  await enterText(composer(), 'draft');
  assert.match(document.body.textContent!, /Page Qwen/);
  await pickMention('deployment-7');
  assert.doesNotMatch(document.body.textContent!, /Page Qwen/);
  assert.ok(draftMention('deployment', 'Deployed Qwen'));
  await pickMention('worker-3');
  await pickMention('catalog-10');
  await enterText(composer(), '/');
  assert.equal(menuOption('catalog-11'), null);
  assert.match(slashMenu()!.textContent!, /assistant.mention.limit/);
  await composerKey('Escape');
  await enterText(composer(), '  检查  ');
  await act(async () => findButton('assistant.send').click());
  assert.deepEqual(chatRequests[0].data.context, {
    path: '/models/deployments/detail'
  });
  assert.equal(chatRequests[0].data.mentions.length, 3);
  assert.equal(chatRequests[0].data.messages.at(-1).content, '  检查  ');
});

test('keeps next-turn mentions when a pending request finishes', async (t) => {
  await mount(t);
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  await submitQuestion();
  await pickMention('deployment-7');
  assert.equal(chatRequests.length, 1);
  assert.equal(chatRequests[0].data.mentions, undefined);
  await act(async () => pending.resolve(reply));
  await act(async () => findButton('assistant.send').click());
  assert.equal(chatRequests[1].data.mentions[0].id, 7);
});

const pickTextFile = async (name: string, bytes: Uint8Array) => {
  const input = document.querySelector<HTMLInputElement>(
    'input[aria-label="assistant.command.file"]'
  )!;
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [{ name, size: bytes.length, arrayBuffer: async () => bytes.buffer }]
  });
  await act(async () =>
    input.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
  );
};

test('attaches files and images through slash commands using the existing message schema', async (t) => {
  await mount(t);
  const picker = document.querySelector<HTMLInputElement>(
    'input[aria-label="assistant.command.file"]'
  )!;
  const open = mock.method(picker, 'click', noop);
  await chooseCommand('/file');
  await enterText(composer(), question);
  assert.equal(open.mock.callCount(), 1);
  assert.equal(composer().value, question);
  await pickTextFile(
    'diagnostics.log',
    new TextEncoder().encode('Decode worker failed')
  );
  await chooseCommand('/image');
  await enterText(composer(), question);
  const draft = composer();
  await act(async () => findButton('assistant.send').click());
  assert.equal(draft.value, '');
  const message = chatRequests[0].data.messages.at(-1);
  assert.deepEqual(Object.keys(message).sort(), ['content', 'images', 'role']);
  assert.deepEqual(message.images, [image]);
  assert.match(message.content, /diagnostics\.log\nDecode worker failed/);
});

test('waits for attachment reads before sending the message', async (t) => {
  await mount(t);
  await enterText(composer(), question);
  const input = document.querySelector<HTMLInputElement>(
    'input[aria-label="assistant.command.file"]'
  )!;
  const bytes = new TextEncoder().encode('late log line');
  const read = Promise.withResolvers<ArrayBuffer>();
  Object.defineProperty(input, 'files', {
    value: [
      { name: 'late.log', size: bytes.length, arrayBuffer: () => read.promise }
    ]
  });
  await act(async () =>
    input.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
  );
  assert.equal(findButton('assistant.send').disabled, true);
  await composerKey('Enter');
  assert.equal(chatRequests.length, 0);
  await act(async () => read.resolve(bytes.buffer));
  assert.equal(findButton('assistant.send').disabled, false);
  await composerKey('Enter');
  assert.match(chatRequests[0].data.messages.at(-1).content, /late log line/);
});

test('rejects invalid and oversized text attachments while preserving the draft', async (t) => {
  await mount(t);
  await enterText(composer(), question);
  await pickTextFile('invalid.txt', Uint8Array.of(0xff, 0xfe));
  assert.match(
    document.querySelector('[role="alert"]')?.textContent ?? '',
    /assistant.attachment.invalidFile/
  );
  await pickTextFile('fake.pdf', new TextEncoder().encode('invalid'));
  assert.match(
    document.querySelector('[role="alert"]')?.textContent ?? '',
    /assistant.attachment.invalidFile/
  );
  await pickTextFile('large.log', new TextEncoder().encode('a'.repeat(12001)));
  assert.match(
    document.querySelector('[role="alert"]')?.textContent ?? '',
    /assistant.attachment.messageTooLong/
  );
  assert.equal(composer().value, question);
  assert.equal(chatRequests.length, 0);
});

test('validates web references and sends the link without fetching its contents', async (t) => {
  await mount(t);
  await chooseCommand('/link');
  await enterText(composer(), question);
  const url = document.querySelector<HTMLInputElement>(
    'input[aria-label="assistant.attachment.url"]'
  )!;
  for (const unsafe of [
    'javascript:alert(1)',
    'data:text/plain,hi',
    'file:///tmp/log'
  ]) {
    await enterText(url, unsafe);
    assert.equal(findButton('OK').disabled, true);
  }
  await enterText(url, 'https://example.test/log-guide');
  await act(async () => findButton('OK').click());
  assert.equal(composer().value, question);
  await act(async () => findButton('assistant.send').click());
  const [message] = chatRequests[0].data.messages;
  assert.match(
    message.content,
    /assistant.attachment.linkNotice\nhttps:\/\/example\.test\/log-guide/
  );
  assert.deepEqual(Object.keys(message).sort(), ['content', 'role']);
});

test('validates the new tool-round limits', () => {
  assert.equal(DEFAULT_TOOL_ROUNDS, 30);
  assert.equal(MAX_TOOL_ROUNDS, 50);
  for (const value of [0, 51, 1.5, '30'])
    assert.equal(isToolRounds(value), false);
  for (const value of [1, 30, 50]) assert.equal(isToolRounds(value), true);
});

for (const [storedRounds, expected] of [
  [null, 30],
  [51, 30],
  [8, 8],
  [12, 12],
  [30, 30],
  [50, 50]
] as const) {
  test(`sends ${expected} tool rounds when browser storage contains ${storedRounds}`, async (t) => {
    await mount(t, storedRounds);
    await submitQuestion();
    assert.equal(chatRequests[0].data.max_tool_rounds, expected);
  });
}

const choices: NonNullable<AssistantReply['choices']> = [
  {
    title: 'Choose a deployment layout',
    options: [
      {
        label: 'Use PD',
        description: 'One Prefill and one Decode',
        prompt: 'Plan a 1P1D deployment'
      },
      { label: 'Use standalone', prompt: 'Plan a standalone deployment' }
    ]
  }
];

const questions: NonNullable<AssistantReply['questions']> = [
  {
    id: 'layout',
    question: 'Which deployment layout?',
    options: [
      { label: 'Standalone', description: 'One deployment', recommended: true },
      { label: 'PD', description: null, recommended: true },
      { label: 'Hybrid' }
    ]
  },
  {
    id: 'cluster',
    question: 'Which cluster?',
    allow_other: false,
    options: [{ label: 'Local' }, { label: 'Remote' }]
  },
  {
    id: 'checks',
    question: 'Which checks?',
    multi_select: true,
    options: [
      { label: 'Health', recommended: true },
      { label: 'Capacity', recommended: true },
      { label: 'Latency' }
    ]
  }
];

test('forwards a mode and returns questions and choices from the done event', async (t) => {
  await mount(t);
  chatResponse = Promise.resolve({ ...reply, choices, questions });
  const result = await sendAssistantChat(
    [{ role: 'user', content: question }],
    context,
    savedModel,
    20,
    10,
    new AbortController().signal,
    noop,
    'optimize'
  );
  assert.equal(chatRequests[0].data.mode, 'optimize');
  assert.deepEqual(result.choices, choices);
  assert.deepEqual(result.questions, questions);
});

test('forwards successful and failed tool results from SSE', async (t) => {
  await mount(t);
  const events: AssistantStreamEvent[] = [
    { type: 'tool', data: 'plan_deployment' },
    { type: 'tool_result', data: { name: 'plan_deployment', ok: true } },
    { type: 'tool', data: 'inspect_cluster_context' },
    {
      type: 'tool_result',
      data: {
        name: 'inspect_cluster_context',
        ok: false,
        error: 'Cluster unavailable'
      }
    }
  ];
  startStream = (controller) => {
    for (const { type, data } of events) controller.enqueue(encode(type, data));
  };
  const received: AssistantStreamEvent[] = [];
  await sendAssistantChat(
    [{ role: 'user', content: question }],
    context,
    savedModel,
    DEFAULT_TOOL_ROUNDS,
    10,
    new AbortController().signal,
    (event) => received.push(event)
  );
  assert.deepEqual(received, events);
});

test('updates the latest pending step with the same tool name and appends unmatched results', () => {
  const start = { type: 'tool', data: 'plan_deployment' } as const;
  const other = { type: 'tool', data: 'inspect_cluster_context' } as const;
  const steps = updateToolSteps([start, other], start);
  const failed = updateToolSteps(steps, {
    type: 'tool_result',
    data: { name: start.data, ok: false, error: 'No candidate' }
  });
  const succeeded = updateToolSteps(failed, {
    type: 'tool_result',
    data: { name: start.data, ok: true }
  });
  assert.deepEqual(steps, [start, other, start]);
  assert.deepEqual(failed, [
    start,
    other,
    { ...start, ok: false, error: 'No candidate' }
  ]);
  assert.deepEqual(succeeded, [
    { ...start, ok: true, error: undefined },
    other,
    { ...start, ok: false, error: 'No candidate' }
  ]);
  assert.deepEqual(
    updateToolSteps([other], {
      type: 'tool_result',
      data: { name: start.data, ok: true }
    }),
    [other, { ...start, ok: true, error: undefined }]
  );
});

const fillOther = async (value: string) => {
  const input = document.querySelector<HTMLInputElement>(
    'input[aria-label="Other"]'
  );
  assert.ok(input);
  await act(async () => {
    input.value = value;
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
};

test('selects a single option and confirms it before sending; a failure keeps that option selected', async (t) => {
  await mount(t);
  const singleReply = {
    ...reply,
    actions: [],
    questions: questions.slice(0, 1)
  };
  chatResponse = Promise.resolve(singleReply);
  await submitQuestion();
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  assert.equal(findButton('Continue').dataset.buttonSize, 'large');
  assert.equal(findButton('Use recommended').dataset.buttonSize, 'large');
  const option = findButton('StandaloneRecommendedOne deployment');
  await act(async () => option.click());
  assert.equal(chatRequests.length, 1);
  assert.equal(option.getAttribute('aria-pressed'), 'true');
  await act(async () => findButton('Continue').click());
  assert.equal(chatRequests.length, 2);
  assert.equal(
    chatRequests[1].data.messages.at(-1).content,
    'Which deployment layout?: Standalone'
  );
  assert.equal(findButton('Continue').disabled, true);
  await act(async () => pending.reject(new Error('disconnected')));
  assert.equal(findButton('Continue').disabled, false);
  assert.equal(
    findButton('StandaloneRecommendedOne deployment').getAttribute(
      'aria-pressed'
    ),
    'true'
  );
  chatResponse = Promise.resolve(reply);
  await act(async () => findButton('assistant.composer.retry').click());
  assert.equal(chatRequests.length, 3);
  assert.deepEqual(
    chatRequests[2].data.messages,
    chatRequests[1].data.messages
  );
  assert.match(
    document.querySelector('article')!.textContent!,
    /Answers submitted/
  );
});

test('submits a trimmed custom answer for a single question and supersedes it on a later composer send', async (t) => {
  await mount(t);
  chatResponse = Promise.resolve({
    ...reply,
    questions: questions.slice(0, 1)
  });
  await submitQuestion();
  await fillOther('   ');
  assert.equal(findButton('Continue').disabled, true);
  await fillOther('  On premises  ');
  await act(async () => findButton('Continue').click());
  assert.equal(
    chatRequests[1].data.messages.at(-1).content,
    'Which deployment layout?: On premises'
  );
  chatResponse = Promise.resolve(reply);
  await submitQuestion();
  assert.match(document.body.textContent!, /Questions closed/);
  assert.equal(document.querySelector('input[aria-label="Other"]'), null);
});

test('requires an answer to each batch question and uses custom text for a single-select question', async (t) => {
  await mount(t);
  chatResponse = Promise.resolve({
    ...reply,
    questions: questions.slice(0, 2)
  });
  await submitQuestion();
  assert.equal(
    document.querySelectorAll('input[aria-label="Other"]').length,
    1
  );
  assert.equal(findButton('Continue').disabled, true);
  await act(async () => findButton('PDRecommended').click());
  assert.equal(
    findButton('PDRecommended').getAttribute('aria-pressed'),
    'true'
  );
  await fillOther('  Hybrid layout  ');
  assert.equal(
    findButton('PDRecommended').getAttribute('aria-pressed'),
    'false'
  );
  assert.equal(findButton('Continue').disabled, true);
  await act(async () => findButton('Remote').click());
  chatResponse = Promise.resolve(reply);
  await act(async () => findButton('Continue').click());
  assert.equal(
    chatRequests[1].data.messages.at(-1).content,
    '1. Which deployment layout?: Hybrid layout\n2. Which cluster?: Remote'
  );
});

test('appends custom text to multi-select answers and removes deselected options', async (t) => {
  await mount(t);
  chatResponse = Promise.resolve({ ...reply, questions: questions.slice(2) });
  await submitQuestion();
  for (const option of [
    'HealthRecommended',
    'CapacityRecommended',
    'Latency',
    'HealthRecommended'
  ]) {
    await act(async () => findButton(option).click());
  }
  assert.equal(chatRequests.length, 1);
  await fillOther(' GPU memory ');
  chatResponse = Promise.resolve(reply);
  await act(async () => findButton('Continue').click());
  assert.equal(
    chatRequests[1].data.messages.at(-1).content,
    'Which checks?: Capacity, Latency, GPU memory'
  );
});

test('never fills an unrecommended question silently', async (t) => {
  await mount(t);
  chatResponse = Promise.resolve({ ...reply, questions });
  await submitQuestion();
  assert.doesNotMatch(document.body.textContent!, /Use recommended/);
  await act(async () =>
    findButton('StandaloneRecommendedOne deployment').click()
  );
  await act(async () => findButton('Remote').click());
  await act(async () => findButton('HealthRecommended').click());
  chatResponse = Promise.resolve(reply);
  await act(async () => findButton('Continue').click());
  assert.equal(
    chatRequests[1].data.messages.at(-1).content,
    '1. Which deployment layout?: Standalone\n2. Which cluster?: Remote\n3. Which checks?: Health'
  );
});

test('prefills the deployment quick-start and opens mentions at the end', async (t) => {
  await mount(t);
  await act(async () =>
    findButton('assistant.quickStart.deploy.label').click()
  );
  assert.equal(chatRequests.length, 0);
  assert.equal(composer().value, 'Help me deploy this model: /');
  assert.equal(composer().selectionStart, composer().value.length);
  assert.equal(document.activeElement, composer());
  assert.ok(menuOption('catalog-10'));
  assert.ok(menuOption('worker-3'));
  assertNoModeTag();
});

for (const mode of ['auto', 'optimize', 'troubleshoot'] as const) {
  test(`sends the ${mode} quick-start prompt immediately`, async (t) => {
    await mount(t);
    await act(async () =>
      findButton(`assistant.quickStart.${mode}.label`).click()
    );
    assert.deepEqual(chatRequests[0].data.messages, [
      { role: 'user', content: `assistant.quickStart.${mode}.prompt` }
    ]);
    assert.equal(chatRequests[0].data.mode, mode);
    assertNoModeTag();
  });
}

test('renders reply choices, sends the option prompt and removes superseded choices', async (t) => {
  await mount(t);
  chatResponse = Promise.resolve({ ...reply, choices });
  await submitQuestion();
  assert.match(document.body.textContent!, /Choose a deployment layout/);
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  await act(async () => findButton('Use PDOne Prefill and one Decode').click());
  assert.deepEqual(chatRequests[1].data.messages.at(-1), {
    role: 'user',
    content: choices[0].options[0].prompt
  });
  assert.equal(chatRequests[1].data.mode, 'auto');
  assert.doesNotMatch(document.body.textContent!, /Choose a deployment layout/);
  await act(async () => pending.resolve(reply));
  assert.doesNotMatch(document.body.textContent!, /Choose a deployment layout/);
});

test('sends image-only turns and aborts without rendering a late reply', async (t) => {
  await mount(t);
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  await act(async () => findButton('upload').click());
  await act(async () => findButton('assistant.send').click());
  const [options] = callsTo('/assistant/chat') as any[];
  assert.deepEqual(options.data.messages, [
    { role: 'user', content: '', images: [image] }
  ]);
  await act(async () => findButton('assistant.stop').click());
  assert.equal(options.signal.aborted, true);
  await act(async () => pending.resolve(reply));
  assert.doesNotMatch(document.body.textContent!, /建议用 vLLM/);
});

test('keeps the draft when the viewport switches between docked and floating layouts', async (t) => {
  await mount(t);
  const defaultWidth = window.innerWidth;
  t.after(() => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: defaultWidth
    });
  });
  const draft = composer();
  await enterText(draft, question);
  assert.equal(
    document.querySelector('[data-resizable]')?.getAttribute('data-resizable'),
    'yes'
  );
  assert.equal(
    document.querySelector('aside')?.getAttribute('data-mask'),
    'false'
  );
  const drawerLayer = () =>
    document.querySelector('aside')?.getAttribute('data-z-index');
  const handleLayer = () =>
    document
      .querySelector('[data-resizable]')
      ?.getAttribute('data-handle-z-index');
  assert.equal(drawerLayer(), '600');
  assert.equal(handleLayer(), '601');
  await act(async () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 700
    });
    window.dispatchEvent(new dom.window.Event('resize'));
  });
  assert.equal(
    document.querySelector('[data-resizable]')?.getAttribute('data-resizable'),
    'no'
  );
  assert.equal(
    document.querySelector('aside')?.getAttribute('data-mask'),
    'true'
  );
  assert.equal(drawerLayer(), '1000');
  assert.equal(handleLayer(), null);
  await act(async () => findButton('assistant.close').click());
  assert.equal(document.querySelector('aside'), null);
  await act(async () => findButton('assistant.title').click());
  assert.equal(composer().value, question);
});

test('hides the dock behind page drawers and restores the same chat and draft', async (t) => {
  await mount(t);
  await submitQuestion();
  await enterText(composer(), 'draft');
  const pageDrawer = document.createElement('div');
  pageDrawer.className = 'ant-drawer ant-drawer-open';
  t.after(() => pageDrawer.remove());

  await act(async () => document.body.append(pageDrawer));
  assert.equal(document.querySelector('aside'), null);
  const slot = document.querySelector('[data-resizable]');
  assert.equal(slot?.getAttribute('data-resizable'), 'no');
  assert.equal(slot?.getAttribute('data-panel-width'), '0');
  assert.equal((slot as HTMLElement).style.display, 'none');

  await act(async () => pageDrawer.classList.remove('ant-drawer-open'));
  assert.equal(slot?.getAttribute('data-resizable'), 'yes');
  assert.equal((slot as HTMLElement).style.display, '');
  assert.equal(composer().value, 'draft');
  assert.ok(chatBody().textContent!.includes(reply.message));
});

test('keeps send and stop actions named and usable in a compact composer', async (t) => {
  const model = {
    ...savedModel,
    model: 'example/long-namespaced-model-with-multiple-suffixes'
  };
  await mount(t, undefined, model, false);
  assistantModels = { deployments: [model], providers: [] };
  await act(async () => findButton('assistant.title').click());
  const defaultWidth = window.innerWidth;
  t.after(() => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: defaultWidth
    });
  });
  await act(async () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 360
    });
    window.dispatchEvent(new dom.window.Event('resize'));
  });
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  await enterText(composer(), question);
  const send = findButton('assistant.send');
  assert.equal(send.textContent, '');
  assert.equal(send.getAttribute('aria-label'), 'assistant.send');
  await act(async () => send.click());
  const stop = findButton('assistant.stop');
  assert.equal(stop.textContent, '');
  assert.equal(stop.getAttribute('aria-label'), 'assistant.stop');
  await act(async () => stop.click());
  assert.equal(chatRequests[0].signal?.aborted, true);
  await act(async () => pending.resolve(reply));
  await act(async () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 700
    });
    window.dispatchEvent(new dom.window.Event('resize'));
  });
  assert.equal(findButton('assistant.send').textContent, 'assistant.send');
});

test('keeps the same open conversation when the header action slot is replaced', async (t) => {
  const root = await mount(t);
  await submitQuestion();
  await enterText(composer(), 'Next draft');
  const replacement = document.createElement('span');
  document.body.append(replacement);
  t.after(() => replacement.remove());
  assert.equal(
    root.actionContainer.querySelector('button')?.getAttribute('aria-pressed'),
    'true'
  );
  await act(async () => root.renderAssistant(null));
  assert.equal(root.actionContainer.childElementCount, 0);
  assert.equal(composer().value, 'Next draft');
  await act(async () => root.renderAssistant(replacement));
  const entry = replacement.querySelector('button')!;
  assert.equal(entry.getAttribute('aria-pressed'), 'true');
  await act(async () => entry.click());
  assert.equal(entry.getAttribute('aria-pressed'), 'false');
  assert.equal(document.querySelector('aside'), null);
  await act(async () => entry.click());
  assert.equal(entry.getAttribute('aria-pressed'), 'true');
  assert.equal(composer().value, 'Next draft');
  assert.match(document.body.textContent!, /建议用 vLLM/);
  assert.equal(chatRequests.length, 1);
});

test('hides the header action when the assistant session has no scope', async (t) => {
  const root = await mount(t);
  assistantUserId = undefined;
  await act(async () => root.renderAssistant());
  assert.equal(root.actionContainer.childElementCount, 0);
  assert.equal(document.querySelector('aside'), null);
});

test('preserves history position and a next draft while new tool activity arrives', async (t) => {
  await mount(t);
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
  startStream = (controller) => {
    stream = controller;
  };
  await submitQuestion();
  const timeline =
    document.querySelector<HTMLDivElement>('[data-chat-scroll]')!;
  assert.deepEqual(initializeScroller.mock.calls[0].arguments, [
    { target: timeline, elements: { viewport: timeline } }
  ]);
  Object.defineProperties(timeline, {
    scrollHeight: { value: 1000 },
    clientHeight: { value: 300 }
  });
  await act(async () => {
    timeline.scrollTop = 200;
    timeline.dispatchEvent(new dom.window.Event('scroll', { bubbles: true }));
  });
  const draft = composer();
  await enterText(draft, '下一条草稿');
  await act(async () =>
    stream!.enqueue(encode('tool', 'get_model_instance_logs'))
  );
  assert.equal(timeline.scrollTop, 200);
  assert.equal(draft.value, '下一条草稿');
  await act(async () => findButton('assistant.newContent').click());
  assert.equal(timeline.scrollTop, 1000);
  await act(async () => pending.resolve(reply));
  assert.equal(draft.value, '下一条草稿');
});

test('sends attached evidence with a non-empty message when the legacy attachment has no restart metadata', async (t) => {
  const root = await mount(t);
  context = {
    path: '/models/deployments/detail',
    resource: 'instance',
    resource_id: 42,
    tab: 'logs',
    selected: 'engine',
    excerpt: 'worker failed',
    captured_at: '2026-12-08T09:00:00Z'
  };
  await act(async () => root.renderAssistant());
  await act(async () => findButton('assistant.send').click());
  assert.deepEqual(chatRequests[0].data.messages, [
    {
      role: 'user',
      content: 'assistant.historicalLog',
      evidence: {
        instance_id: 42,
        excerpt: 'worker failed',
        captured_at: '2026-12-08T09:00:00Z',
        container: 'engine'
      }
    }
  ]);
});

test('selects a model when Analyze Logs opens a fresh drawer and passes the previous log source', async (t) => {
  const root = await mount(t, undefined, null, false);
  context = {
    path: '/models/deployments/detail',
    resource: 'instance',
    resource_id: 42,
    tab: 'logs',
    selected: 'engine',
    restart: 'previous'
  };
  openRequest = {};
  t.after(() => {
    openRequest = undefined;
  });
  await act(async () => root.renderAssistant());
  assert.equal(callsTo('/assistant/models').length, 1);
  assertNoModeTag();
  await act(async () => findButton('assistant.send').click());
  assert.deepEqual(chatRequests[0].data.selection, savedModel);
  assert.equal(chatRequests[0].data.mode, 'auto');
  assertNoModeTag();
  assert.match(
    chatRequests[0].data.messages[0].content,
    /Selected log source: run .*previous, container engine/
  );
  assert.equal(chatRequests[0].data.messages[0].evidence, undefined);
  assert.equal(chatRequests[0].data.context.restart, undefined);
});

test('navigation changes context for new turns only', async (t) => {
  const root = await mount(t);
  await submitQuestion();
  context = { path: '/resources/workers/detail', model_id: 8 };
  await act(async () => root.renderAssistant());
  await submitQuestion();
  assert.deepEqual(
    (callsTo('/assistant/chat') as any[]).map(({ data }) => data.context),
    [{ path: '/models/deployments/detail', model_id: 7 }, context]
  );
  assert.equal(callsTo('/models').length, 0);
});

const mutations = () =>
  request.mock.calls.filter(({ arguments: args }) => {
    const options = args[1] as any;
    return (
      args[0].startsWith('/models') &&
      ['POST', 'PUT', 'DELETE'].includes(options?.method)
    );
  });

for (const [type, endpoint, method, after] of [
  ['update_model', '/models/7', 'PUT', { description: 'new' }],
  ['scale_model', '/models/7', 'PUT', { replicas: 2 }],
  ['restart_model', '/models/7/restart', 'POST', {}],
  ['delete_model', '/models/7', 'DELETE', {}],
  ['rollback_model', '/models/7/rollback', 'POST', {}]
] as const) {
  test(`confirms ${type} through the existing API exactly once`, async (t) => {
    await mount(t);
    const action: ModelAction = {
      type,
      model_id: 7,
      model_name: 'confirmed-model',
      before: { replicas: 1, description: 'old' },
      after,
      revision: 1,
      current_revision: 2,
      changed_fields: []
    };
    chatResponse = Promise.resolve({ ...reply, actions: [action] });
    await submitQuestion();
    assert.equal(mutations().length, 0);
    const confirm = findButton(
      type === 'update_model'
        ? 'assistant.action.saveConfiguration'
        : 'assistant.action.' + type
    );
    await act(async () => {
      confirm.click();
      confirm.click();
    });
    const [mutation] = mutations();
    assert.equal(mutations().length, 1);
    assert.equal(mutation.arguments[0], endpoint);
    assert.equal((mutation.arguments[1] as any).method, method);
    if (method === 'PUT') {
      const { source, huggingface_repo_id, ...patch } = (
        mutation.arguments[1] as any
      ).data;
      assert.equal(source, 'huggingface');
      assert.equal(huggingface_repo_id, 'Qwen/Qwen3-0.6B');
      assert.deepEqual(
        Object.fromEntries(
          Object.entries(patch).filter(([, value]) => value !== undefined)
        ),
        { name: 'confirmed-model', ...after }
      );
    }
    assert.match(
      document.body.textContent!,
      type === 'delete_model'
        ? /confirmed-model.*assistant.action.removed/
        : type === 'update_model'
          ? /confirmed-model.*assistant.action.savedConfiguration/
          : /confirmed-model.*assistant.action.submitted/
    );
  });
}

test('cancelled model card issues no write', async (t) => {
  await mount(t);
  chatResponse = Promise.resolve({
    ...reply,
    actions: [
      {
        type: 'delete_model',
        model_id: 7,
        model_name: 'confirmed-model',
        before: { replicas: 1 },
        after: {},
        changed_fields: []
      }
    ]
  });
  await submitQuestion();
  await act(async () => findButton('assistant.action.cancel').click());
  assert.equal(mutations().length, 0);
  assert.match(document.body.textContent!, /assistant.action.cancelled/);
});

test('created deployment publishes invalidation, shows failure then readiness, and anchors follow-up', async (t) => {
  await mount(t);
  const deploymentScope = {
    configuration_fingerprint: 'a'.repeat(64),
    restarting_since: null
  };
  const legacyReply = {
    ...reply,
    deployment_intent: { repo_id: 'Qwen/Qwen3-0.6B' }
  };
  chatResponse = Promise.resolve(legacyReply);
  createResponse = Promise.resolve({ id: 42, ...deploymentScope });
  observedModel = { ...observedModel, ...deploymentScope };
  const changes: number[] = [];
  t.after(subscribeModelChanges(({ id }) => changes.push(id)));
  const error =
    "Failed to find candidate: couldn't connect to Hugging Face or locate cached files";
  observedInstances = [
    { id: 56, name: 'qwen-fixture', state: 'pending', state_message: error }
  ];
  await submitQuestion();
  assert.deepEqual(changes, []);
  await act(async () => findButton('assistant.deploy.confirm').click());
  assert.deepEqual(changes, [42]);
  assert.match(document.body.textContent!, /assistant.progress.blocked/);
  assert.ok(document.body.textContent?.includes(error));
  assert.doesNotMatch(
    document.body.textContent!,
    /assistant.progress.ready(?!Count)/
  );
  observedModel = { ...observedModel, ready_replicas: 1 };
  observedInstances = [{ id: 56, name: 'qwen-fixture', state: 'running' }];
  await act(async () => findButton('assistant.progress.checkAgain').click());
  assert.match(
    document.body.textContent!,
    /assistant.progress.inferenceUnverified/
  );
  assert.ok(
    document.body.textContent?.includes(error),
    'the earlier observation remains in chat'
  );
  await submitQuestion();
  const { data } = chatRequests.at(-1)!;
  assert.equal(Object.hasOwn(data, 'deployment_intent'), false);
  assert.deepEqual(data.context, {
    path: '/models/deployments/detail',
    model_id: 7,
    deployment_id: 42
  });
  assert.deepEqual(
    data.messages.find((message: any) => message.receipt?.state === 'submitted')
      ?.receipt,
    { model_id: 42, operation: 'deploy_model', state: 'submitted' }
  );
  assert.ok(modelFetch.mock.calls.every(({ arguments: [id] }) => id === 42));
});

test('202 deletion refreshes on acceptance and removal and stops observation on close', async (t) => {
  const root = await mount(t);
  const changes: number[] = [];
  t.after(subscribeModelChanges(({ id }) => changes.push(id)));
  deletionStatus = 202;
  chatResponse = Promise.resolve({
    ...reply,
    actions: [
      {
        type: 'delete_model',
        model_id: 7,
        model_name: 'confirmed-model',
        before: { replicas: 1 },
        after: {},
        changed_fields: []
      }
    ]
  });
  await submitQuestion();
  await act(async () => findButton('assistant.action.delete_model').click());
  assert.deepEqual(changes, [7]);
  assert.match(document.body.textContent!, /assistant.action.deleting/);
  assert.doesNotMatch(document.body.textContent!, /assistant.action.removed/);
  modelMissing = true;
  await act(async () => findButton('assistant.action.refreshOutcome').click());
  assert.deepEqual(changes, [7, 7]);
  assert.match(document.body.textContent!, /assistant.action.removed/);
  assert.equal(mutations().length, 1);
  const lastSignal = requestSignal;
  await act(async () => root.render(null));
  assert.equal(lastSignal?.aborted, true);
});

test('renders split stream text before done and retains it on failure', async (t) => {
  await mount(t);
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  startStream = (controller) => {
    const packet = encode('text', 'partial answer');
    controller.enqueue(packet.slice(0, 13));
    controller.enqueue(packet.slice(13));
    controller.enqueue(encode('tool', 'plan_deployment'));
  };
  await submitQuestion();
  assert.match(document.body.textContent!, /partial answer/);
  assert.match(
    execution().textContent!,
    /Plan deploymentassistant.activity.stepRunning/
  );
  await act(async () => pending.reject(new Error('Upstream failed')));
  assert.match(document.body.textContent!, /partial answer.*Upstream failed/);
  assert.equal(mutations().length, 0);
});

test('reports cluster context inspection as the running tool task', async (t) => {
  await mount(t);
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  startStream = (controller) =>
    controller.enqueue(encode('tool', 'inspect_cluster_context'));
  await submitQuestion();
  assert.match(
    execution().textContent!,
    /Inspect cluster contextassistant.activity.stepRunning/
  );
  await act(async () => pending.resolve(reply));
});

test('keeps the sent image and original log evidence after navigation', async (t) => {
  const root = await mount(t);
  context = {
    path: '/models/deployments/detail',
    model_id: 7,
    resource: 'instance',
    resource_id: 23,
    selected: 'engine',
    excerpt: 'old diagnostic',
    captured_at: '2026-12-03T00:00:00Z',
    restart: 'previous'
  };
  await act(async () => root.renderAssistant());
  await act(async () => findButton('upload').click());
  await submitQuestion();
  context = { path: '/resources/workers/detail', model_id: 8 };
  await act(async () => root.renderAssistant());
  await submitQuestion();
  const chat = chatRequests.at(-1)?.data;
  assert.equal(chat.context.model_id, 8);
  assert.equal(chat.messages[0].images[0], image);
  assert.deepEqual(chat.messages[0].evidence, {
    instance_id: 23,
    excerpt: 'old diagnostic',
    captured_at: '2026-12-03T00:00:00Z',
    container: 'engine',
    restart: 'previous'
  });
});

test('saves the evaluated configuration then restarts with one confirmation', async (t) => {
  await mount(t);
  const patch = {
    backend_parameters: ['--max-model-len', '8192'],
    env: { INFERENCE_TUNING: 'protected-field-value' },
    roles: [{ name: 'decode', replicas: 2 }]
  };
  chatResponse = Promise.resolve({
    ...reply,
    actions: [
      {
        type: 'update_model',
        model_id: 7,
        model_name: 'confirmed-model',
        before: {
          replicas: 1,
          backend_parameters: ['--max-model-len', '4096']
        },
        after: { ...patch, env: { INFERENCE_TUNING: '••••••' } },
        patch,
        can_restart: true,
        changed_fields: Object.keys(patch)
      }
    ]
  });
  await submitQuestion();
  assert.equal(mutations().length, 0);
  assert.doesNotMatch(document.body.textContent!, /protected-field-value/);
  const confirm = findButton('assistant.action.saveAndRestart');
  await act(async () => {
    confirm.click();
    confirm.click();
  });
  const writes = mutations();
  assert.deepEqual(
    writes.map((call) => call.arguments[0]),
    ['/models/7', '/models/7/restart']
  );
  const submittedConfig = (writes[0].arguments[1] as any).data;
  for (const key of Object.keys(patch)) {
    assert.deepEqual(submittedConfig[key], patch[key as keyof typeof patch]);
  }
  await submitQuestion();
  const receipts = chatRequests
    .at(-1)
    ?.data.messages.flatMap((message: any) =>
      message.receipt ? [message.receipt] : []
    );
  assert.deepEqual(receipts, [
    { model_id: 7, operation: 'update_model', state: 'savedConfiguration' },
    { model_id: 7, operation: 'restart_model', state: 'submitted' }
  ]);
});

for (const type of ['restart_model', 'update_model'] as const) {
  test(`observes the restart submitted by ${type} until ready`, async (t) => {
    const root = await mount(t);
    const fingerprint = 'a'.repeat(64);
    const restartingSince = new Date().toISOString();
    const base = {
      id: 7,
      replicas: 1,
      ready_replicas: 0,
      restarting_since: restartingSince
    };
    observedModel = { ...base, configuration_fingerprint: fingerprint };
    const instance = { id: 53, name: 'engine', state: 'starting' };
    observedInstances = [instance];

    const saveAndRestart = type === 'update_model';
    if (saveAndRestart) {
      savedFingerprint = fingerprint;
      modelFetch.mock.mockImplementationOnce(async () => base);
    }
    const onReceipt = mock.fn();
    await act(async () =>
      root.render(
        h(ModelActionCard, {
          action: {
            type,
            model_id: 7,
            model_name: 'confirmed-model',
            before: { replicas: 1, description: 'old' },
            after: saveAndRestart ? { description: 'new' } : {},
            can_restart: saveAndRestart,
            changed_fields: saveAndRestart ? ['description'] : []
          },
          canDeploy: true,
          onNavigate: noop,
          onReceipt
        })
      )
    );
    await act(async () =>
      findButton(
        saveAndRestart
          ? 'assistant.action.saveAndRestart'
          : 'assistant.action.restart_model'
      ).click()
    );
    assert.equal(modelFetch.mock.calls.length, 2);
    assert.deepEqual(modelFetch.mock.calls[0].arguments, [
      7,
      { skipErrorHandler: true }
    ]);
    assert.match(document.body.textContent!, /assistant.progress.starting/);
    assert.doesNotMatch(
      document.body.textContent!,
      /assistant.progress.superseded/
    );

    const [modelStream, instanceStream] = watches.slice(-2);
    await act(async () =>
      instanceStream.handler([
        { type: 2, data: { ...instance, state: 'running' } }
      ])
    );
    await act(async () =>
      modelStream.handler([
        {
          type: 2,
          data: { ...observedModel, ready_replicas: 1, restarting_since: null }
        }
      ])
    );
    assert.match(
      document.body.textContent!,
      /assistant.progress.ready(?!Count)/
    );
    const receipts = onReceipt.mock.calls.map(
      ({ arguments: [, receipt] }) => receipt
    );
    assert.deepEqual(receipts.slice(-2), [
      {
        model_id: 7,
        operation: 'restart_model',
        state: 'submitted',
        configuration_fingerprint: fingerprint,
        restarting_since: restartingSince
      },
      {
        model_id: 7,
        operation: 'observe',
        state: 'ready',
        configuration_fingerprint: fingerprint,
        restarting_since: restartingSince
      }
    ]);
  });
}

test('keeps an accepted restart when the scope request fails', async (t) => {
  await mount(t);
  modelFetch.mock.mockImplementationOnce(async () => {
    throw new Error('Model detail unavailable');
  });
  assert.deepEqual(await restartSavedModel(7, 'saved-fingerprint'), {
    configuration_fingerprint: 'saved-fingerprint',
    restarting_since: undefined
  });
  assert.equal(mutations().length, 1);
});

test('attributes a new restart only when the previous restart timestamp is known', () => {
  const model = {
    id: 7,
    replicas: 1,
    ready_replicas: 0,
    restarting_since: '2026-12-04T01:00:00Z'
  };
  assert.equal(operationChanged({}, model), false);
  assert.equal(operationChanged({ restarting_since: null }, model), true);
  assert.equal(
    operationChanged({ restarting_since: '2026-12-03T01:00:00Z' }, model),
    true
  );
  assert.equal(
    operationChanged({ restarting_since: model.restarting_since }, model),
    false
  );
});

for (const outcome of [
  'save',
  'resume',
  'cancel',
  'save-fails',
  'resume-fails'
] as const) {
  test(`parameter card for a paused deployment: ${outcome}`, async (t) => {
    await mount(t);
    modelReplicas = 0;
    modelVersion = 'before-save';
    failSave = outcome === 'save-fails';
    failResume = outcome === 'resume-fails';
    const shouldResume = outcome !== 'save';
    const patch = {
      backend_parameters: [
        '--max-model-len=2048',
        '--gpu-memory-utilization=0.85'
      ]
    };
    const action: ModelAction = {
      type: 'update_model',
      model_id: 7,
      model_name: 'confirmed-model',
      before: {
        replicas: 0,
        ready_replicas: 0,
        backend_parameters: [
          '--max-model-len=2048',
          '--gpu-memory-utilization=0.7'
        ],
        image_name: null
      },
      after: {
        ...patch,
        image_name: null,
        ...(shouldResume && { replicas: 2 })
      },
      patch,
      changed_fields: [
        'backend_parameters',
        'image_name',
        ...(shouldResume ? ['replicas'] : [])
      ],
      expected_updated_at: 'before-save',
      parameter_changes: [
        {
          flag: '--gpu-memory-utilization',
          before: ['--gpu-memory-utilization=0.7'],
          after: ['--gpu-memory-utilization=0.85']
        }
      ],
      resume_replicas: shouldResume ? 2 : undefined
    };
    chatResponse = Promise.resolve({ ...reply, actions: [action] });
    await submitQuestion();
    const changes = Array.from(
      document.querySelectorAll<HTMLTableRowElement>('article table tbody tr'),
      (row) => Array.from(row.cells, ({ textContent }) => textContent)
    );
    assert.deepEqual(changes.at(-1), [
      'models.form.backend_parameters',
      '--gpu-memory-utilization=0.7',
      '--gpu-memory-utilization=0.85'
    ]);
    assert.doesNotMatch(
      document.body.textContent!,
      /--max-model-len|image_name|models\.form\.backend_version/
    );
    if (shouldResume)
      assert.deepEqual(changes[0], ['models.form.replicas', '0', '2']);
    assert.equal(mutations().length, 0);
    const key =
      outcome === 'cancel'
        ? 'cancel'
        : shouldResume
          ? 'saveAndResume'
          : 'saveConfiguration';
    await act(async () => {
      const button = findButton(`assistant.action.${key}`);
      button.click();
      button.click();
    });
    const writes = mutations();
    if (outcome === 'cancel') {
      assert.equal(writes.length, 0);
      return;
    }
    assert.equal(writes.length, shouldResume && !failSave ? 2 : 1);
    assert.equal((writes[0].arguments[1] as any).data.replicas, undefined);
    if (writes.length === 2) {
      const scale = writes[1].arguments[1] as any;
      assert.equal(scale.data.replicas, 2);
      assert.equal(
        scale.headers['X-GPUStack-Expected-Updated-At'],
        'after-save'
      );
    }
    assert.equal(modelReplicas, outcome === 'resume' ? 2 : 0);
    if (failResume) {
      assert.match(
        document.body.textContent!,
        /assistant.action.resumeFailedAfterSave.*Resume rejected/
      );
      assert.doesNotMatch(
        document.body.textContent!,
        /assistant.action.resumeAccepted/
      );
    }
  });
}

test('labels a version clear and displays role parameters individually', async (t) => {
  await mount(t);
  const role = { name: 'decode', replicas: 3, backend: 'vLLM' };
  chatResponse = Promise.resolve({
    ...reply,
    actions: [
      {
        type: 'update_model',
        model_id: 7,
        model_name: 'confirmed-model',
        before: {
          backend_version: '0.34.0',
          roles: [
            { ...role, backend_parameters: ['--limit=4', '--unchanged=6'] }
          ]
        },
        after: {
          backend_version: null,
          roles: [
            { ...role, backend_parameters: ['--limit=8', '--unchanged=6'] }
          ]
        },
        changed_fields: ['backend_version', 'roles'],
        parameter_changes: [
          {
            role: 'decode',
            flag: '--limit',
            before: ['--limit=4'],
            after: ['--limit=8']
          }
        ]
      }
    ]
  });
  await submitQuestion();
  const changes = Array.from(
    document.querySelectorAll<HTMLTableRowElement>('article table tbody tr'),
    (row) => Array.from(row.cells, ({ textContent }) => textContent)
  );
  assert.deepEqual(changes, [
    ['models.form.backendVersion', '0.34.0', '–'],
    [
      'models.form.roles.decode · models.form.backend_parameters',
      '--limit=4',
      '--limit=8'
    ]
  ]);
  assert.doesNotMatch(
    document.body.textContent!,
    /backend_version|--unchanged|\{"name":"decode"/
  );
  assert.equal(mutations().length, 0);
});

const execution = () =>
  document.querySelector('section[aria-label="assistant.executionSteps"]')!;

test('groups streaming tool activity, collapses on completion and excludes it from chat history', async (t) => {
  await mount(t);
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  startStream = (controller) => {
    controller.enqueue(encode('text', 'Placement analysis'));
    controller.enqueue(encode('tool', 'plan_deployment'));
    controller.enqueue(
      encode('tool_result', { name: 'plan_deployment', ok: true })
    );
    controller.enqueue(encode('tool', 'new_tool'));
    controller.enqueue(encode('tool_result', { name: 'new_tool', ok: true }));
    controller.enqueue(encode('text', reply.message));
  };
  await submitQuestion();
  const summary = execution().querySelector('button')!;
  assert.equal(summary.getAttribute('aria-expanded'), 'true');
  assert.match(
    execution().textContent!,
    /Plan deployment.*assistant.activity.genericStep/
  );
  assert.doesNotMatch(execution().textContent!, /plan_deployment|new_tool/);
  assert.match(document.body.textContent!, /Placement analysis/);

  await act(async () => pending.resolve(reply));
  assert.equal(summary.getAttribute('aria-expanded'), 'false');
  assert.match(summary.textContent!, /assistant.activity.completed/);
  await act(async () => summary.click());
  await act(async () =>
    findButton('Plan deploymentassistant.toolSucceeded').click()
  );
  assert.match(
    execution().textContent!,
    /assistant.activity.toolNameplan_deployment/
  );
  assert.doesNotMatch(document.body.textContent!, /Placement analysis/);
  assert.equal(document.body.textContent!.split(reply.message).length - 1, 1);
  await submitQuestion();
  const prior = chatRequests.at(-1)?.data.messages[1];
  assert.equal(prior.content, reply.message);
  assert.doesNotMatch(
    JSON.stringify(prior),
    /Placement analysis|plan_deployment|new_tool/
  );
});

test('merges consecutive attempts and keeps recovered errors in details', async (t) => {
  await mount(t);
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  let stream: ReadableStreamDefaultController<Uint8Array>;
  startStream = (controller) => {
    stream = controller;
    stream.enqueue(encode('tool', 'plan_deployment'));
    stream.enqueue(
      encode('tool_result', {
        name: 'plan_deployment',
        ok: false,
        error: 'Invalid cluster',
        retryable: true
      })
    );
  };

  await submitQuestion();
  const markers = () =>
    [...execution().querySelectorAll('[data-status]')].map((marker) =>
      marker.getAttribute('data-status')
    );
  assert.deepEqual(markers(), ['retrying']);
  assert.doesNotMatch(execution().textContent!, /Invalid cluster/);
  await act(async () => stream.enqueue(encode('tool', 'plan_deployment')));
  assert.deepEqual(markers(), ['retrying']);

  await act(async () => {
    stream.enqueue(
      encode('tool_result', {
        name: 'plan_deployment',
        ok: true
      })
    );
    stream.enqueue(encode('tool', 'inspect_cluster_context'));
    stream.enqueue(
      encode('tool_result', {
        name: 'inspect_cluster_context',
        ok: false,
        error: 'Check again'
      })
    );
    stream.enqueue(encode('tool', 'inspect_cluster_context'));
    stream.enqueue(
      encode('tool_result', {
        name: 'inspect_cluster_context',
        ok: true
      })
    );
    pending.resolve(reply);
  });

  const summary = execution().querySelector('button')!;
  assert.equal(summary.getAttribute('aria-expanded'), 'false');
  assert.match(summary.textContent!, /assistant.activity.completed/);
  await act(async () => summary.click());
  assert.deepEqual(markers(), ['succeeded', 'succeeded']);
  assert.equal(execution().querySelectorAll('li').length, 2);
  assert.match(execution().textContent!, /assistant.activity.retries/);
  assert.doesNotMatch(execution().textContent!, /Invalid cluster|Check again/);
  await act(async () =>
    findButton('Plan deploymentassistant.toolSucceeded').click()
  );
  assert.match(execution().textContent!, /Invalid cluster/);
  assert.doesNotMatch(execution().textContent!, /Check again/);
});

test('leaves an unrecovered validation error visible when the turn ends', async (t) => {
  await mount(t);
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  startStream = (stream) => {
    stream.enqueue(encode('tool', 'plan_deployment'));
    stream.enqueue(
      encode('tool_result', {
        name: 'plan_deployment',
        ok: false,
        error: 'Invalid cluster',
        retryable: true
      })
    );
  };
  await submitQuestion();
  await act(async () => pending.resolve(reply));
  assert.equal(
    execution().querySelector('button')?.getAttribute('aria-expanded'),
    'true'
  );
  assert.ok(execution().querySelector('[data-status="failed"]'));
  assert.match(
    execution().textContent!,
    /assistant.activity.failed.*Invalid cluster/
  );
});

test('keeps a failed tool and its error visible after completion', async (t) => {
  await mount(t);
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  startStream = (controller) => {
    controller.enqueue(encode('tool', 'plan_deployment'));
    controller.enqueue(
      encode('tool_result', { name: 'plan_deployment', ok: true })
    );
    controller.enqueue(encode('tool', 'inspect_cluster_context'));
    controller.enqueue(
      encode('tool_result', {
        name: 'inspect_cluster_context',
        ok: false,
        error: 'Cluster unavailable'
      })
    );
  };
  const assertStatuses = () => {
    const steps = [...execution().querySelectorAll('li')];
    assert.match(
      steps[0].textContent!,
      /Plan deploymentassistant.toolSucceeded/
    );
    assert.match(
      steps[1].textContent!,
      /Inspect cluster contextassistant.toolFailedCluster unavailable/
    );
    assert.equal(
      execution().querySelector('button')?.getAttribute('aria-expanded'),
      'true'
    );
  };
  await submitQuestion();
  assertStatuses();
  await act(async () => pending.resolve(reply));
  assertStatuses();
  assert.match(
    execution().querySelector('[role="status"]')?.textContent!,
    /assistant.activity.failed/
  );
});

test('localizes tool labels while streaming and distinguishes missing results', async (t) => {
  await mount(t);
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  const tools = [
    ['ask_user_questions', 'Ask clarifying questions'],
    ['inspect_model_instance', 'Inspect model instance'],
    ['get_model_instance_logs', 'Read instance logs'],
    ['get_resource_metrics', 'Read resource metrics'],
    ['get_benchmarks', 'Read benchmark results'],
    ['propose_benchmark', 'Prepare benchmark proposal']
  ];
  startStream = (controller) => {
    for (const [tool] of tools) controller.enqueue(encode('tool', tool));
  };
  await submitQuestion();
  assert.equal(
    execution().querySelector('[role="status"]')?.textContent,
    'assistant.activity.running'
  );
  for (const [, label] of tools)
    assert.ok(execution().textContent!.includes(label));
  await act(async () => pending.resolve(benchmarkReply));
  const summary = execution().querySelector('button')!;
  assert.match(summary.textContent!, /assistant.activity.recorded/);
  await act(async () => summary.click());
  assert.equal(execution().querySelectorAll('li').length, tools.length);
  for (const [, label] of tools)
    assert.ok(
      execution().textContent!.includes(label + 'assistant.activity.unfinished')
    );
});
test('hides execution steps for a text-only stream', async (t) => {
  await mount(t);
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  startStream = (controller) =>
    controller.enqueue(encode('text', 'Let me check that'));

  await submitQuestion();
  assert.match(document.body.textContent!, /Let me check that/);
  assert.ok(!execution());

  await act(async () =>
    pending.resolve({ ...reply, message: 'Answer', actions: [] })
  );
  assert.match(document.body.textContent!, /Answer/);
  assert.ok(!execution());
});

for (const changed of [
  { configuration_fingerprint: 'changed' },
  { restarting_since: '2026-12-04T01:00:00Z' }
]) {
  test(`stops attribution on later ${Object.keys(changed)[0]}`, async (t) => {
    await mount(t);
    const fingerprint = 'a'.repeat(64);
    const base = {
      id: 42,
      replicas: 1,
      ready_replicas: 0,
      configuration_fingerprint: fingerprint,
      restarting_since: null
    };
    createResponse = Promise.resolve(base);
    observedModel = base;
    observedInstances = [
      { id: 53, name: 'engine', state: 'downloading', download_progress: 2 }
    ];
    await submitQuestion();
    await act(async () => findButton('assistant.deploy.confirm').click());
    const [modelStream, instanceStream] = watches.slice(-2);
    await act(async () =>
      instanceStream.handler([
        { type: 2, data: { ...observedInstances[0], download_progress: 20 } }
      ])
    );
    await expandInstanceDetails();
    assert.match(document.body.textContent!, /20%/);
    assert.equal(modelFetch.mock.calls.length, 1);
    await act(async () =>
      modelStream.handler([{ type: 2, data: { ...base, ...changed } }])
    );
    assert.match(document.body.textContent!, /assistant.progress.superseded/);
    assert.doesNotMatch(
      document.body.textContent!,
      /assistant.progress.ready(?!Count)/
    );
    assert.equal(modelStream.cancel.mock.calls.length, 1);
    assert.equal(instanceStream.cancel.mock.calls.length, 1);
    await submitQuestion();
    const { messages } = chatRequests.at(-1)!.data;
    assert.ok(
      messages.some((item: any) => item.receipt?.state === 'superseded')
    );
    assert.ok(!messages.some((item: any) => item.receipt?.state === 'ready'));
  });
}

const pdInstances = ['prefill', 'decode', 'router'].map((role, i) => ({
  id: i + 6,
  name: `engine-${i + 6}`,
  role,
  state: role === 'router' ? 'starting' : 'running',
  state_message: '',
  download_progress: 100
}));
const pdModel = {
  id: 42,
  replicas: 1,
  ready_replicas: 2,
  state: 'partial',
  role_status: {
    router: { desired: 1, ready: 0 },
    decode: { desired: 1, ready: 1 },
    prefill: { desired: 1, ready: 1 }
  }
};
const runningPDInstances = pdInstances.map((instance) => ({
  ...instance,
  state: 'running'
}));
const runningPDModel = {
  ...pdModel,
  ready_replicas: 3,
  state: 'running',
  role_status: { ...pdModel.role_status, router: { desired: 1, ready: 1 } }
};

test('requires every PD role and backend router registration for readiness', () => {
  assert.equal(describeDeployment(pdModel, pdInstances).kind, 'partial');
  assert.equal(
    describeDeployment(
      {
        ...runningPDModel,
        state: 'partial',
        state_message: 'waiting for upstream registration'
      },
      runningPDInstances
    ).kind,
    'partial'
  );
  assert.equal(
    describeDeployment(runningPDModel, runningPDInstances).kind,
    'ready'
  );
  assert.equal(
    describeDeployment({ ...runningPDModel, stale: true }, runningPDInstances)
      .kind,
    'stale'
  );
});

test('honors the PD readiness policy and derives per-role counts when status is absent', () => {
  const model = {
    ...runningPDModel,
    role_status: {
      ...runningPDModel.role_status,
      prefill: { desired: 2, ready: 1 }
    }
  };
  const roles = Object.entries(model.role_status).map(([name, status]) => ({
    name,
    replicas: status.desired
  }));
  for (const source of [model, { ...model, role_status: {}, roles }]) {
    const full = describeDeployment(
      { ...source, disaggregation: { readiness: 'all' } },
      runningPDInstances
    );
    assert.equal(full.kind, 'partial');
    assert.deepEqual(full.roleStatus, model.role_status);
    const any = describeDeployment(
      { ...source, state: null, disaggregation: { readiness: 'any_per_role' } },
      runningPDInstances
    );
    assert.equal(any.kind, 'ready');
  }
});

test('prioritizes blocked, paused, restart and download states for PD deployments', () => {
  const withRouterState = (state: string, state_message = '') => [
    ...pdInstances.slice(0, 2),
    { ...pdInstances[2], state, state_message }
  ];
  assert.equal(
    describeDeployment(pdModel, withRouterState('error')).kind,
    'blocked'
  );
  assert.equal(
    describeDeployment(pdModel, withRouterState('unreachable')).kind,
    'blocked'
  );
  assert.equal(
    describeDeployment(pdModel, withRouterState('pending', 'No GPU')).kind,
    'blocked'
  );
  assert.equal(
    describeDeployment({ ...pdModel, state: 'error', replicas: 0 }, []).kind,
    'blocked'
  );
  assert.equal(
    describeDeployment({ ...pdModel, replicas: 0 }, pdInstances).kind,
    'paused'
  );
  assert.equal(
    describeDeployment(
      { ...runningPDModel, restarting_since: new Date().toISOString() },
      runningPDInstances
    ).kind,
    'starting'
  );
  assert.equal(
    describeDeployment(pdModel, withRouterState('downloading')).kind,
    'downloading'
  );
});

test('keeps standalone replica and running-instance readiness checks', () => {
  const model = { replicas: 1, ready_replicas: 1 };
  const instance = { ...pdInstances[0], role: null };
  assert.equal(describeDeployment(model, [instance]).kind, 'ready');
  assert.equal(
    describeDeployment({ ...model, stale: true }, [instance]).kind,
    'stale'
  );
  assert.equal(
    describeDeployment({ ...model, state: 'partial' }, [instance]).kind,
    'waiting'
  );
  assert.equal(
    describeDeployment(model, [{ ...instance, state: 'starting' }]).kind,
    'starting'
  );
  assert.equal(
    describeDeployment({ ...model, ready_replicas: 0 }, [instance]).kind,
    'waiting'
  );
});

test('shows PD role progress and keeps watching until ready before emitting a receipt', async (t) => {
  await mount(t);
  observedModel = pdModel;
  observedInstances = pdInstances;
  await submitQuestion();
  await act(async () => findButton('assistant.deploy.confirm').click());
  const [modelStream, instanceStream] = watches.slice(-2);
  const progress = document.querySelector('[data-type="info"]')!;
  assert.match(progress.textContent!, /assistant.progress.partial/);
  assert.match(
    progress.textContent!,
    /models.form.roles.prefill1 \/ 1 readymodels.form.roles.decode1 \/ 1 readymodels.form.roles.router0 \/ 1 ready/
  );
  await expandInstanceDetails();
  assert.match(
    document.querySelector('article details')?.textContent ?? '',
    /engine-8 · #8models.form.roles.router/
  );
  assert.doesNotMatch(
    progress.textContent!,
    /2\/1|assistant.progress.ready(?!Count)/
  );
  assert.equal(modelStream.cancel.mock.calls.length, 0);
  await submitQuestion();
  assert.ok(
    !chatRequests
      .at(-1)!
      .data.messages.some(
        (entry: any) => entry.receipt?.operation === 'observe'
      )
  );
  await act(async () =>
    instanceStream.handler([{ type: 2, data: runningPDInstances[2] }])
  );
  assert.match(progress.textContent!, /assistant.progress.partial/);
  await act(async () =>
    modelStream.handler([
      { type: 2, data: { ...runningPDModel, degradations: ['ratio_unmet'] } }
    ])
  );
  const ready = document.querySelector('[data-type="success"]')!;
  assert.match(ready.textContent!, /assistant.progress.ready(?!Count)/);
  assert.match(ready.textContent!, /models.pd.degraded.ratio/);
  assert.equal(modelStream.cancel.mock.calls.length, 1);
  await submitQuestion();
  assert.ok(
    chatRequests
      .at(-1)!
      .data.messages.some(
        (entry: any) =>
          entry.receipt?.operation === 'observe' &&
          entry.receipt.state === 'ready'
      )
  );
});

test('reconnect rebuilds the instance snapshot, and same-config automatic retry can become ready', async (t) => {
  await mount(t);
  const model = {
    id: 42,
    replicas: 1,
    ready_replicas: 0,
    configuration_fingerprint: 'a'.repeat(64)
  };
  createResponse = Promise.resolve(model);
  observedModel = model;
  const retry = { id: 54, name: 'retained-engine', state: 'starting' };
  observedInstances = [
    retry,
    { id: 53, name: 'removed-engine', state: 'downloading' }
  ];
  await submitQuestion();
  await act(async () => findButton('assistant.deploy.confirm').click());
  const [modelStream, instanceStream] = watches.slice(-2);
  await expandInstanceDetails();
  assert.match(document.body.textContent!, /removed-engine/);
  observedInstances = [retry];
  await act(async () => instanceStream.beforeReconnect());
  await act(async () => instanceStream.handler([{ type: 1, data: retry }]));
  assert.doesNotMatch(document.body.textContent!, /removed-engine/);
  await act(async () => {
    instanceStream.handler([
      { type: 2, data: { ...retry, state: 'running', restart_count: 1 } }
    ]);
    modelStream.handler([{ type: 2, data: { ...model, ready_replicas: 1 } }]);
  });
  assert.match(document.body.textContent!, /assistant.progress.ready(?!Count)/);
  assert.equal(modelStream.cancel.mock.calls.length, 1);
});
