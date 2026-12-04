import { useIntl } from '@umijs/max';
import { Descriptions, Flex, Typography } from 'antd';
import type { ModelAction } from './api';

type Role = { name: string; [field: string]: unknown };

const labels: Record<string, string> = {
  backend: 'models.form.backend',
  backend_version: 'models.form.backendVersion',
  backend_parameters: 'models.form.backend_parameters',
  description: 'common.table.description',
  replicas: 'models.form.replicas',
  ready_replicas: 'assistant.action.ready',
  image_name: 'assistant.action.image',
  run_command: 'assistant.action.runCommand',
  roles: 'models.form.roles',
  env: 'models.form.env',
  gpu_selector: 'models.form.gpuselector',
  gpu_type_selector: 'models.form.gpuType',
  scaling_schedule: 'models.form.scaling',
  gather: 'models.form.gather.title',
  speculative_config: 'models.form.speculativeDecoding',
  lora_list: 'models.form.lora.label'
};

const render = (value: unknown) =>
  value == null || value === ''
    ? '–'
    : typeof value === 'object'
      ? JSON.stringify(value)
      : String(value);

export function modelActionChanges(
  action: ModelAction,
  intl: ReturnType<typeof useIntl>
) {
  const t = (id: string) => intl.formatMessage({ id });
  const label = (field: string) => (labels[field] ? t(labels[field]) : field);
  const paramChanges = action.parameter_changes;
  const rows = Object.keys(action.after).flatMap((field) => {
    if (paramChanges && (field === 'backend_parameters' || field === 'roles'))
      return [];
    const before = render(action.before[field]);
    const after = render(action.after[field]);
    if (before === after) {
      return field === 'env' && action.changed_fields.includes(field)
        ? [
            <Descriptions.Item key={field} label={label(field)}>
              {t('assistant.action.envValuesChanged')}
            </Descriptions.Item>
          ]
        : [];
    }
    return [
      <Descriptions.Item key={field} label={label(field)}>
        {before} → {after}
      </Descriptions.Item>
    ];
  });

  if (paramChanges) {
    const original = new Map(
      ((action.before.roles ?? []) as Role[]).map((role) => [role.name, role])
    );
    const proposed = new Map(
      ((action.after.roles ?? []) as Role[]).map((role) => [role.name, role])
    );
    for (const name of new Set([...original.keys(), ...proposed.keys()])) {
      const before = original.get(name);
      const after = proposed.get(name);
      if (!before || !after) {
        rows.push(
          <Descriptions.Item key={name} label={label('roles')}>
            {before ? name : '–'} → {after ? name : '–'}
          </Descriptions.Item>
        );
      }
      for (const field of new Set([
        ...Object.keys(before ?? {}),
        ...Object.keys(after ?? {})
      ])) {
        if (field === 'name' || field === 'backend_parameters') continue;
        const oldValue = render(before?.[field]);
        const newValue = render(after?.[field]);
        if (oldValue !== newValue)
          rows.push(
            <Descriptions.Item
              key={`${name}:${field}`}
              label={`${name} · ${label(field)}`}
            >
              {oldValue} → {newValue}
            </Descriptions.Item>
          );
      }
    }

    for (const change of paramChanges) {
      const title = change.role
        ? `${change.role} · ${label('backend_parameters')}`
        : label('backend_parameters');
      rows.push(
        <Descriptions.Item
          key={`${change.role ?? ''}:${change.flag}`}
          label={title}
        >
          <Flex gap="small" wrap align="center">
            <Typography.Text code>
              {change.before.join(', ') || '–'}
            </Typography.Text>
            →
            <Typography.Text code>
              {change.after.join(', ') || '–'}
            </Typography.Text>
          </Flex>
        </Descriptions.Item>
      );
    }
    if (
      !paramChanges.length &&
      !rows.length &&
      ['backend_parameters', 'roles'].some((field) =>
        action.changed_fields.includes(field)
      )
    ) {
      rows.push(
        <Descriptions.Item
          key="parameter-format"
          label={label('backend_parameters')}
        >
          {t('assistant.action.parameterFormatUpdated')}
        </Descriptions.Item>
      );
    }
  }

  for (const field of ['replicas', 'ready_replicas']) {
    if (
      !Object.hasOwn(action.before, field) ||
      rows.some((row) => row.key === field)
    )
      continue;
    rows.push(
      <Descriptions.Item key={field} label={label(field)}>
        {render(action.before[field])}
      </Descriptions.Item>
    );
  }
  return rows;
}
