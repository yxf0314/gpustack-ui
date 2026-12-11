import { JSDOM } from 'jsdom';
import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';

const dom = new JSDOM(
  '<!doctype html><html><body><div id="root"></div></body></html>'
);
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true
});
after(() => dom.window.close());

let tenant = 'org-1';
const request = mock.fn(async (_path: string, _options?: any) => ({
  id: 11,
  name: 'qwen',
  source: 'huggingface',
  huggingface_repo_id: 'Qwen/Qwen3-0.6B',
  cluster_id: 9,
  owner_principal_id: 42,
  updated_at: 'expected',
  replicas: 0,
  env: { HF_TOKEN: 'unchanged-token' },
  role_status: { prefill: { ready: 0 } }
}));
const evaluationsModelSpec = mock.fn(
  async (_data: unknown, _options: unknown) => ({
    results: [{ compatible: true }]
  })
);
const moduleUrl = (path: string) => new URL(path, import.meta.url).href;
mock.module(moduleUrl('../../../pages/llmodels/apis/index.ts'), {
  namedExports: {
    evaluationsModelSpec,
    queryModelDetail: mock.fn(),
    restartModel: mock.fn()
  }
});
mock.module(moduleUrl('../../../pages/llmodels/model-changes.ts'), {
  namedExports: { modelTenantKey: () => tenant }
});
mock.module(moduleUrl('../../../atoms/settings.ts'), {
  namedExports: { userSettingsHelperAtom: null }
});
mock.module('@umijs/max', {
  namedExports: {
    request,
    useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id })
  }
});
mock.module('jotai', {
  namedExports: { useAtomValue: () => ({ isDarkTheme: false }) }
});
mock.module('@gpustack/core-ui/json-editor', {
  namedExports: { JsonEditor: () => null }
});
const preloadYamlEditor = mock.fn();
mock.module('@gpustack/core-ui/yaml-editor', {
  namedExports: { preloadYamlEditor }
});
mock.module('antd', {
  namedExports: {
    Button: () => null,
    Flex: () => null,
    Typography: { Text: () => null }
  }
});
mock.module(moduleUrl('../action-summary.tsx'), {
  namedExports: {
    ActionCode: () => null,
    ActionDetails: () => null,
    ActionNotice: () => null
  }
});

const {
  deployEditableConfig,
  editedModelAction,
  evaluateActionConfig,
  evaluateModelAction,
  parseActionConfig,
  redactActionConfig
} = await import('../action-edit.ts');
const { ActionConfiguration, useActionEditor } =
  await import('../action-editor.tsx');
const { applyModelAction, StaleModelAction } =
  await import('../model-action.ts');

for (const editable of [undefined, false, true]) {
  test(`preloads the raw configuration editor only when editable (${editable})`, async (t) => {
    preloadYamlEditor.mock.resetCalls();
    const config = { number: 1 };
    const Probe = () => {
      const editor = useActionEditor({
        initial: config,
        config,
        enabled: editable ?? false,
        parse: JSON.parse,
        evaluate: async () => {}
      });
      return h(ActionConfiguration, {
        config,
        editor: editable === undefined ? undefined : editor
      });
    };
    const root = createRoot(document.getElementById('root')!);
    t.after(async () => act(async () => root.unmount()));
    await act(async () => root.render(h(Probe)));
    assert.equal(preloadYamlEditor.mock.callCount(), editable ? 1 : 0);
    await act(async () => root.render(h(Probe)));
    assert.equal(preloadYamlEditor.mock.callCount(), editable ? 1 : 0);
  });
}

test('preserves credentials and lets unmasked configuration be edited', () => {
  const original = {
    name: 'qwen',
    cluster_id: 9,
    backend_version: '0.8.1',
    backend_parameters: ['--max-model-len=8192'],
    env: {
      CUDA_VISIBLE_DEVICES: '0',
      NCCL_P2P_DISABLE: '1',
      HF_TOKEN: 'unchanged-token'
    },
    roles: [
      { name: 'prefill', replicas: 1, gpu_selector: { gpus_per_replica: 2 } },
      { name: 'decode', replicas: 1, env: { TOKEN: 'decode-token' } }
    ]
  };
  const config = deployEditableConfig(original);
  const view = redactActionConfig(config) as typeof original;
  assert.equal(view.backend_version, '0.8.1');
  assert.deepEqual(view.backend_parameters, ['--max-model-len=8192']);
  assert.doesNotMatch(JSON.stringify(view), /unchanged-token|decode-token/);

  const draft = {
    ...view,
    backend_parameters: ['--max-model-len=16384'],
    roles: [{ ...view.roles[0], replicas: 2 }, view.roles[1]]
  };
  const applied = parseActionConfig(config, JSON.stringify(draft), true);
  assert.deepEqual(applied.backend_parameters, ['--max-model-len=16384']);
  assert.ok(Array.isArray(applied.roles));
  assert.equal(applied.roles[0].replicas, 2);
  assert.deepEqual(applied.env, original.env);
  assert.deepEqual(applied.roles[1].env, original.roles[1].env);
  for (const bad of [
    { ...draft, cluster_id: 10 },
    { ...draft, model_id: 1 },
    { ...draft, env: { ...view.env, HF_TOKEN: 'replacement' } },
    { ...draft, backend_parameters: ['--api-key=new-token'] },
    { ...draft, roles: [{ ...view.roles[0], name: 'router' }, view.roles[1]] },
    { ...draft, roles: [view.roles[0], { ...view.roles[1], env: {} }] }
  ]) {
    assert.throws(
      () => parseActionConfig(config, JSON.stringify(bad), true),
      /editLockedField|editInvalidField/
    );
  }
});

const action = {
  type: 'update_model' as const,
  model_id: 11,
  model_name: 'qwen',
  expected_updated_at: 'expected',
  patch: {
    backend_parameters: ['--max-model-len=8192'],
    env: { HF_TOKEN: 'unchanged-token' }
  },
  before: { backend_parameters: ['--max-model-len=4096'], replicas: 0 },
  after: {
    backend_parameters: ['--max-model-len=8192'],
    env: { HF_TOKEN: '••••••' }
  },
  changed_fields: ['backend_parameters', 'env'],
  parameter_changes: [
    {
      flag: '--max-model-len',
      before: ['--max-model-len=4096'],
      after: ['--max-model-len=8192']
    }
  ]
};

test('evaluates a replacement and saves the same edited configuration without resuming a paused model', async () => {
  request.mock.resetCalls();
  evaluationsModelSpec.mock.resetCalls();
  const signal = new AbortController().signal;
  const patch = parseActionConfig(
    action.patch,
    JSON.stringify({
      ...redactActionConfig(action.patch),
      backend_parameters: ['--max-model-len=16384']
    }),
    false
  );
  const edited = editedModelAction(action, patch);
  assert.equal(edited.parameter_changes, null);
  assert.deepEqual(edited.after.backend_parameters, ['--max-model-len=16384']);
  assert.deepEqual(edited.after.env, { HF_TOKEN: '••••••' });
  assert.throws(
    () =>
      parseActionConfig(
        action.patch,
        JSON.stringify({
          ...redactActionConfig(action.patch),
          replicas: 1
        }),
        false
      ),
    /editLockedField/
  );

  await evaluateModelAction(edited, signal, tenant);
  const [data, options] = evaluationsModelSpec.mock.calls[0].arguments;
  assert.deepEqual(data, {
    replacement_model_id: 11,
    cluster_id: 9,
    model_specs: [
      {
        name: 'qwen',
        source: 'huggingface',
        huggingface_repo_id: 'Qwen/Qwen3-0.6B',
        backend_parameters: ['--max-model-len=16384'],
        env: { HF_TOKEN: 'unchanged-token' },
        replicas: 0
      }
    ]
  });
  assert.deepEqual(options, { signal, skipErrorHandler: true });
  await applyModelAction(edited, tenant);
  const write = request.mock.calls.find(
    ({ arguments: [, options] }) => options.method === 'PUT'
  )!.arguments[1];
  assert.equal(write.headers['X-GPUStack-Expected-Updated-At'], 'expected');
  assert.deepEqual(write.data.env, { HF_TOKEN: 'unchanged-token' });
  assert.deepEqual(write.data.backend_parameters, ['--max-model-len=16384']);
  assert.equal(Object.hasOwn(write.data, 'replicas'), false);
  await assert.rejects(
    evaluateModelAction(
      { ...edited, expected_updated_at: 'expired' },
      signal,
      tenant
    ),
    StaleModelAction
  );
  assert.equal(evaluationsModelSpec.mock.calls.length, 1);
});

test('requires a check for the latest valid draft and restores the original on discard', async (t) => {
  const checks: { number: number; signal: AbortSignal; resolve: () => void }[] =
    [];
  const initial = { number: 1 };
  let editor!: ReturnType<typeof useActionEditor<typeof initial>>;
  const Probe = () => {
    editor = useActionEditor({
      initial,
      config: initial,
      enabled: true,
      parse: JSON.parse,
      evaluate: (candidate, signal) =>
        new Promise<void>((resolve) =>
          checks.push({ number: candidate.number, signal, resolve })
        )
    });
    return null;
  };
  const root = createRoot(document.getElementById('root')!);
  t.after(async () => act(async () => root.unmount()));
  await act(async () => root.render(h(Probe)));
  assert.deepEqual(editor.confirmed(), { number: 1 });
  await act(async () => editor.onChange('{"number":2}'));
  assert.deepEqual(editor.preview, { number: 2 });
  assert.equal(editor.confirmed(), undefined);
  await act(async () => {
    void editor.check();
  });
  assert.equal(editor.checking, true);
  assert.equal(editor.confirmed(), undefined);
  await act(async () => editor.onChange('{"number":'));
  assert.equal(checks[0].signal.aborted, true);
  assert.deepEqual(editor.preview, { number: 2 });
  assert.equal(editor.error?.key, 'editInvalidJson');
  await act(async () => editor.onChange('{"number":3}'));
  await act(async () => {
    void editor.check();
  });
  await act(async () => checks[0].resolve());
  assert.equal(editor.confirmed(), undefined);
  await act(async () => checks[1].resolve());
  assert.deepEqual(editor.confirmed(), { number: 3 });
  await act(async () => editor.reset());
  assert.deepEqual(editor.confirmed(), initial);

  await act(async () => editor.onChange('{"number":4}'));
  await act(async () => {
    void editor.check();
  });
  tenant = 'org-2';
  await act(async () => checks[2].resolve());
  assert.equal(editor.confirmed(), undefined);
  tenant = 'org-1';
});

test('a resource refusal keeps editor confirmation unavailable and masks secret text', async () => {
  evaluationsModelSpec.mock.mockImplementationOnce(async () => ({
    results: [
      { compatible: false, scheduling_messages: ['Cannot place private-token'] }
    ]
  }));
  await assert.rejects(
    evaluateActionConfig(
      {
        cluster_id: 9,
        source: 'huggingface',
        env: { HF_TOKEN: 'private-token' }
      },
      new AbortController().signal
    ),
    {
      key: 'editCheckFailed',
      field: 'Cannot place ••••••'
    }
  );
});

test('an unknown initial preflight error cannot be cleared by the editor', async (t) => {
  const initial = { number: 1 };
  const evaluate = mock.fn(async () => undefined);
  let editor!: ReturnType<typeof useActionEditor<typeof initial>>;
  const Probe = () => {
    editor = useActionEditor({
      initial,
      config: initial,
      enabled: true,
      initiallyBlocked: true,
      parse: JSON.parse,
      evaluate
    });
    return null;
  };
  const root = createRoot(document.getElementById('root')!);
  t.after(async () => act(async () => root.unmount()));
  await act(async () => root.render(h(Probe)));
  await act(async () => editor.onChange('{"number":2}'));
  await act(async () => editor.check());
  assert.equal(editor.editable, false);
  assert.equal(evaluate.mock.calls.length, 0);
  assert.equal(editor.confirmed(), undefined);
});
