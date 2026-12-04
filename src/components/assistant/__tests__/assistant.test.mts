import { createJSONStorage } from 'jotai/utils';
import { JSDOM } from 'jsdom';
import assert from 'node:assert/strict';
import { after, mock, test, type TestContext } from 'node:test';
import {
  act,
  forwardRef,
  Fragment,
  createElement as h,
  type ReactNode
} from 'react';
import { createRoot } from 'react-dom/client';
import type { AssistantModel, AssistantReply, ModelAction } from '../api';

const noop = () => null;
const container = ({ children }: { children: ReactNode }) =>
  h('div', null, children);
const button = ({ onClick, disabled, children, 'aria-label': label }: any) =>
  h('button', { onClick, disabled, 'aria-label': label }, children ?? label);
let observedModel: any;
let observedInstances: any[];
let deletionStatus = 200;
let modelMissing = false;
let modelReplicas = 1;
let modelVersion: string | undefined;
let failSave = false;
let failResume = false;
let requestSignal: AbortSignal | undefined;
const modelFetch = mock.fn(
  async (_id: number, options?: { signal?: AbortSignal }) => {
    requestSignal = options?.signal;
    if (modelMissing) throw { isAxiosError: true, response: { status: 404 } };
    return observedModel;
  }
);
const instanceFetch = mock.fn(async () => ({ items: observedInstances }));
mock.module('../../../pages/llmodels/apis/index.ts', {
  namedExports: {
    MODELS_API: '/models',
    queryModelDetail: modelFetch,
    queryModelInstancesList: instanceFetch
  }
});
const request = mock.fn(
  async (url: string, _options?: unknown): Promise<unknown> => {
    if (url === '/assistant/config')
      return { enabled: true, model: 'Qwen3-0.6B' };
    if (url === '/models') return createResponse;
    if (url === '/models/7' && (_options as any)?.method === 'DELETE')
      return { status: deletionStatus };
    if (url === '/models/7/revisions') return { items: [{ revision: 2 }] };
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
        description: 'old'
      };
    throw new Error(`Unexpected URL: ${url}`);
  }
);

let context: ReturnType<
  typeof import('../page-context').useAssistantPageContext
>['context'] = {
  path: '/models/deployments/detail',
  model_id: 7
};
const image = 'data:image/png;base64,QQ==';
mock.module('../page-context.ts', {
  namedExports: {
    useAssistantPageContext: () => ({ context, clearExcerpt: noop })
  }
});
mock.module('../../full-markdown/index.tsx', {
  defaultExport: ({ content }: any) => h('div', null, content)
});
mock.module('../../../pages/playground/components/upload-img.tsx', {
  defaultExport: ({ handleUpdateImgList }: any) =>
    h(
      'button',
      {
        onClick: () => handleUpdateImgList([{ dataUrl: image }])
      },
      'upload'
    )
});
mock.module('@ant-design/icons', {
  namedExports: { RobotOutlined: noop, SendOutlined: noop, StopOutlined: noop }
});
type WatchConfig = {
  url: string;
  params?: { id: number };
  handler: (events: { type: number; data: any }[]) => void;
  beforeReconnect: () => Promise<void>;
};
const watches: (WatchConfig & { cancel: ReturnType<typeof mock.fn> })[] = [];

mock.module('@gpustack/core-ui', {
  namedExports: {
    CopyButton: noop,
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
    GSDrawer: ({ open, title, children, footer }: any) =>
      open ? h('aside', null, title, children, footer) : null
  }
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
mock.module('@umijs/max', {
  namedExports: {
    request,
    useModel: () => ({ initialState: { currentUser: { id: 1 } } }),
    useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
    useLocation: () => ({
      pathname: '/models/deployments/detail',
      search: '?id=7'
    }),
    useAccess: () => ({ canSeeOrgAdmin: true }),
    Link: ({ to, onClick, children }: any) =>
      h('a', { href: to, onClick }, children)
  }
});
mock.module('antd', {
  namedExports: {
    Button: button,
    FloatButton: button,
    Image: ({ src }: any) => h('img', { src }),
    Tag: container,
    Card: ({ title, children }: any) => h('article', null, title, children),
    Descriptions: Object.assign(container, {
      Item: ({ label, children }: any) => h('div', null, label, children)
    }),
    Flex: forwardRef<HTMLDivElement, { children?: ReactNode; role?: string }>(
      ({ children, role }, ref) => h('div', { ref, role }, children)
    ),
    Input: {
      TextArea: ({ value, disabled, onChange }: any) =>
        h('textarea', { value, disabled, onInput: onChange, onChange: noop })
    },
    Spin: noop,
    Typography: { Text: container },
    Alert: ({ type, title, description }: any) =>
      h(
        'div',
        { role: type === 'error' ? 'alert' : 'status' },
        title,
        description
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

const { default: Assistant } = await import('../index.tsx');
const { nsLocal } = await import('@gpustack/core-ui/utils');
const { useAssistantModel } = await import('../use-assistant-model.ts');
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

const mount = async (t: TestContext, storedRounds?: number | null) => {
  dom.window.localStorage.clear();
  if (storedRounds !== undefined) {
    nsLocal.set(
      'assistantToolRounds',
      JSON.stringify({ [scope]: storedRounds })
    );
  }
  context = { path: '/models/deployments/detail', model_id: 7 };
  request.mock.resetCalls();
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
  failSave = false;
  failResume = false;
  chatResponse = Promise.resolve(reply);
  createResponse = Promise.resolve({ id: 42 });
  const root = createRoot(document.getElementById('root')!);
  t.after(async () => act(async () => root.unmount()));
  await act(async () => root.render(h(Assistant)));
  await act(async () => findButton('assistant.title').click());
  return root;
};

const findButton = (text: string) => {
  const button = Array.from(document.querySelectorAll('button')).find(
    (button) => button.textContent === text
  );
  assert.ok(button, `Button ${text} should be visible`);
  return button;
};
const submitQuestion = async () => {
  const input = document.querySelector('textarea')!;
  await act(async () => {
    input.value = question;
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  await act(async () => findButton('assistant.send').click());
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
    max_tool_rounds: 8,
    context_messages: 10
  });

  await act(async () => pendingReply.resolve(reply));
  assert.ok(document.body.textContent!.includes(reply.message));
  assert.equal(document.querySelector('script'), null);
  assert.match(document.body.textContent!, /GPU 资源 · 1 张可用 GPU/);
  assert.doesNotMatch(document.body.textContent!, /未知操作/);
  assert.match(
    document.body.textContent!,
    /models\.form\.backendvLLMmodels\.form\.backend_parameters/
  );
  assert.equal(callsTo('/models').length, 0);
});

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
    '助手暂不可用'
  );
  assert.equal(document.querySelector('textarea')?.value, question);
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
    /Qwen\/Qwen3-0\.6B.*#3.*models\.form\.backendvLLM 0\.33\.0.*--max-model-len=2048/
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
  assert.doesNotMatch(document.body.textContent!, /assistant\.deploy\.confirm/);
  assert.equal(callsTo('/models').length, 1);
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

test('uses a changed saved model without reloading the page', async (t) => {
  const root = await mount(t);
  const selection: AssistantModel = {
    source: 'provider',
    provider_id: 2,
    model: 'Selected-Qwen'
  };
  function SaveModelPreference() {
    const { save } = useAssistantModel();
    return h('button', { onClick: () => save(selection) }, 'Save model');
  }
  await act(async () =>
    root.render(h(Fragment, null, h(Assistant), h(SaveModelPreference)))
  );
  await act(async () => findButton('Save model').click());
  await act(async () => findButton('assistant.title').click());
  assert.match(document.body.textContent!, /Selected-Qwen/);
  await submitQuestion();
  const [chat] = callsTo('/assistant/chat') as any[];
  assert.deepEqual(chat.data.selection, selection);
});

for (const [storedRounds, expected] of [
  [null, 8],
  [13, 8],
  [12, 12]
] as const) {
  test(`sends ${expected} tool rounds when browser storage contains ${storedRounds}`, async (t) => {
    await mount(t, storedRounds);
    await submitQuestion();
    assert.equal(chatRequests[0].data.max_tool_rounds, expected);
  });
}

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

test('navigation changes context for new turns only', async (t) => {
  const root = await mount(t);
  await submitQuestion();
  context = { path: '/resources/workers/detail', model_id: 8 };
  await act(async () => root.render(h(Assistant)));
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
    const confirm = findButton('assistant.action.confirm');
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
  assert.doesNotMatch(document.body.textContent!, /assistant.progress.ready/);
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
  await act(async () => findButton('assistant.action.confirm').click());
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
    controller.enqueue(encode('tool', 'evaluate_deployment'));
  };
  await submitQuestion();
  assert.match(
    document.body.textContent!,
    /partial answer.*assistant.checkingDeployment/
  );
  await act(async () => pending.reject(new Error('Upstream failed')));
  assert.match(document.body.textContent!, /partial answer.*Upstream failed/);
  assert.equal(mutations().length, 0);
});

test('reports deployment guide reads as reading data', async (t) => {
  await mount(t);
  const pending = Promise.withResolvers<AssistantReply>();
  chatResponse = pending.promise;
  startStream = (controller) =>
    controller.enqueue(encode('tool', 'get_deployment_guide'));
  await submitQuestion();
  assert.equal(
    document.querySelector('[role="status"]')?.textContent,
    'assistant.readingData'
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
  await act(async () => root.render(h(Assistant)));
  await act(async () => findButton('upload').click());
  await submitQuestion();
  context = { path: '/resources/workers/detail', model_id: 8 };
  await act(async () => root.render(h(Assistant)));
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
    assert.match(
      document.body.textContent!,
      /--gpu-memory-utilization=0.7\s*→\s*--gpu-memory-utilization=0.85/
    );
    assert.doesNotMatch(
      document.body.textContent!,
      /--max-model-len|image_name|models\.form\.backend_version/
    );
    if (shouldResume) assert.match(document.body.textContent!, /0\s*→\s*2/);
    assert.equal(mutations().length, 0);
    const key =
      outcome === 'cancel'
        ? 'cancel'
        : shouldResume
          ? 'saveAndResume'
          : 'confirm';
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
  assert.match(
    document.body.textContent!,
    /models\.form\.backendVersion0\.34\.0\s*→\s*–/
  );
  assert.match(
    document.body.textContent!,
    /decode · models\.form\.backend_parameters--limit=4\s*→\s*--limit=8/
  );
  assert.doesNotMatch(
    document.body.textContent!,
    /backend_version|--unchanged|\{"name":"decode"/
  );
  assert.equal(mutations().length, 0);
});

test('retains streamed analysis and tools without resending them as history', async (t) => {
  await mount(t);
  startStream = (controller) => {
    controller.enqueue(encode('text', 'Placement analysis'));
    controller.enqueue(encode('tool', 'evaluate_deployment'));
    controller.enqueue(encode('text', reply.message));
  };
  await submitQuestion();
  assert.match(
    document.body.textContent!,
    /assistant.executionSteps.*Placement analysis.*evaluate_deployment/
  );
  assert.equal(document.body.textContent!.split(reply.message).length - 1, 1);
  await submitQuestion();
  const prior = chatRequests.at(-1)?.data.messages[1];
  assert.equal(prior.content, reply.message);
  assert.doesNotMatch(
    JSON.stringify(prior),
    /Placement analysis|evaluate_deployment/
  );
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
      configuration_fingerprint: fingerprint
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
    assert.match(document.body.textContent!, /20%/);
    assert.equal(modelFetch.mock.calls.length, 1);
    await act(async () =>
      modelStream.handler([{ type: 2, data: { ...base, ...changed } }])
    );
    assert.match(document.body.textContent!, /assistant.progress.superseded/);
    assert.doesNotMatch(document.body.textContent!, /assistant.progress.ready/);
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
  assert.match(document.body.textContent!, /assistant.progress.ready/);
  assert.equal(modelStream.cancel.mock.calls.length, 1);
});
