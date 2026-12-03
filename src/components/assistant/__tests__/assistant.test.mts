import { JSDOM } from 'jsdom';
import assert from 'node:assert/strict';
import { after, mock, test, type TestContext } from 'node:test';
import { act, forwardRef, createElement as h, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { AssistantReply } from '../api';

const noop = () => null;
const container = ({ children }: { children: ReactNode }) =>
  h('div', null, children);
const button = ({ onClick, disabled, children, 'aria-label': label }: any) =>
  h('button', { onClick, disabled, 'aria-label': label }, children ?? label);
const request = mock.fn(
  async (url: string, _options?: unknown): Promise<unknown> => {
    if (url === '/assistant/config')
      return { enabled: true, model: 'Qwen3-0.6B' };
    if (url === '/assistant/chat') return chatResponse;
    if (url === '/models') return createResponse;
    throw new Error(`Unexpected URL: ${url}`);
  }
);

mock.module('@ant-design/icons', {
  namedExports: { RobotOutlined: noop, SendOutlined: noop }
});
mock.module('@gpustack/core-ui', {
  namedExports: {
    useBodyScroll: () => ({
      saveScrollHeight: noop,
      restoreScrollHeight: noop
    }),
    GSDrawer: ({ open, title, children, footer }: any) =>
      open ? h('aside', null, title, children, footer) : null
  }
});
mock.module('@umijs/max', {
  namedExports: {
    request,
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
after(() => dom.window.close());

const { default: Assistant } = await import('../index.tsx');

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
    { type: 'other_action', title: '未知操作', description: '', payload }
  ],
  sources: [{ name: 'GPU 资源', summary: '1 张可用 GPU' }]
};
let chatResponse: Promise<AssistantReply>;
let createResponse: Promise<{ id: number }>;

const mount = async (t: TestContext) => {
  request.mock.resetCalls();
  chatResponse = Promise.resolve(reply);
  createResponse = Promise.resolve({ id: 42 });
  const root = createRoot(document.getElementById('root')!);
  t.after(async () => act(async () => root.unmount()));
  await act(async () => root.render(h(Assistant)));
  await act(async () => findButton('assistant.title').click());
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
  request.mock.calls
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
  assert.deepEqual(callsTo('/assistant/chat'), [
    {
      method: 'POST',
      data: {
        messages: [{ role: 'user', content: question }],
        context: { path: '/models/deployments/detail', model_id: 7 }
      },
      skipErrorHandler: true
    }
  ]);

  await act(async () => pendingReply.resolve(reply));
  assert.match(
    document.body.textContent!,
    /建议用 vLLM 部署。<script>unsafe\(\)<\/script>/
  );
  assert.equal(document.querySelector('script'), null);
  assert.match(document.body.textContent!, /GPU 资源 · 1 张可用 GPU/);
  assert.doesNotMatch(document.body.textContent!, /未知操作/);
  assert.match(
    document.body.textContent!,
    /models\.form\.backendvLLMmodels\.form\.backend_parameters/
  );
  assert.equal(callsTo('/models').length, 0);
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
    document.querySelector('[role="status"] a')?.getAttribute('href'),
    '/models/deployments/detail?id=42'
  );
  assert.equal(
    document.querySelector('[role="status"] a')?.textContent,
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
