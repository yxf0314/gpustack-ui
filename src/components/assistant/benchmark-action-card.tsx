import { Link, useIntl } from '@umijs/max';
import { Button, Typography } from 'antd';
import { useRef, useState } from 'react';
import { ActionConfiguration } from './action-editor';
import {
  ActionCard,
  ActionCluster,
  ActionFacts,
  ActionMetadata,
  ActionNotice,
  ActionTarget
} from './action-summary';
import {
  createAssistantBenchmark,
  getRequestError,
  type BenchmarkAction,
  type OperationReceipt
} from './api';

type BenchmarkStatus =
  | { state: 'pending'; error?: string }
  | { state: 'submitting' }
  | { state: 'cancelled' }
  | { state: 'submitted'; created: { id: number; name: string } };

export default function BenchmarkActionCard({
  action,
  canDeploy,
  onNavigate,
  onReceipt,
  onAdjust,
  superseded = false
}: {
  action: BenchmarkAction;
  canDeploy: boolean;
  onNavigate: () => void;
  onReceipt: (message: string, receipt: OperationReceipt) => void;
  onAdjust?: () => void;
  superseded?: boolean;
}) {
  const intl = useIntl();
  const t = (id: string, values?: Record<string, number>) =>
    intl.formatMessage({ id: `assistant.benchmark.${id}` }, values);
  const [status, setStatus] = useState<BenchmarkStatus>({ state: 'pending' });
  const locked = useRef(false);
  const { payload } = action;
  const cancelled = intl.formatMessage({ id: 'assistant.action.cancelled' });
  const canRespond = canDeploy && !superseded && status.state === 'pending';

  const report = (state: 'submitted' | 'cancelled', message: string) =>
    onReceipt(`${message} · ${payload.name}`, {
      model_id: action.model_id,
      operation: action.type,
      state
    });

  const cancel = () => {
    if (!canRespond || locked.current) return;
    locked.current = true;
    setStatus({ state: 'cancelled' });
    report('cancelled', cancelled);
  };

  const confirm = async () => {
    if (!canRespond || locked.current) return;
    locked.current = true;
    setStatus({ state: 'submitting' });
    let created;
    try {
      created = await createAssistantBenchmark(payload);
    } catch (error) {
      locked.current = false;
      setStatus({
        state: 'pending',
        error: getRequestError(error, t('error'))
      });
      return;
    }
    setStatus({ state: 'submitted', created });
    report('submitted', t('created'));
  };

  const tokenLengths = [
    payload.dataset_input_tokens == null
      ? null
      : t('inputTokens', { count: payload.dataset_input_tokens }),
    payload.dataset_output_tokens == null
      ? null
      : t('outputTokens', { count: payload.dataset_output_tokens })
  ]
    .filter(Boolean)
    .join(' / ');

  const pending =
    !superseded &&
    (status.state === 'pending' || status.state === 'submitting');
  const actionText = (id: string) =>
    intl.formatMessage({ id: 'assistant.action.' + id });
  const statusText =
    status.state === 'submitted'
      ? t('created')
      : actionText(
          status.state === 'cancelled'
            ? 'cancelled'
            : status.state === 'submitting'
              ? 'working'
              : superseded
                ? 'replaced'
                : 'pending'
        );
  const tone =
    status.state === 'submitted'
      ? 'success'
      : status.state === 'submitting'
        ? 'transitioning'
        : pending
          ? 'warning'
          : 'inactive';
  const facts = [];
  if (payload.request_rate != null)
    facts.push({
      key: 'rate',
      label: t('requestRate'),
      value: t('requestRateValue', { count: payload.request_rate })
    });
  if (payload.total_requests != null)
    facts.push({
      key: 'requests',
      label: t('totalRequests'),
      value: t('totalRequestsValue', { count: payload.total_requests })
    });
  if (payload.dataset_name)
    facts.push({
      key: 'dataset',
      label: t('dataset'),
      value: tokenLengths
        ? payload.dataset_name + ' (' + tokenLengths + ')'
        : payload.dataset_name
    });

  return (
    <ActionCard
      title={intl.formatMessage({
        id: 'assistant.benchmark.title',
        defaultMessage: action.title
      })}
      status={statusText}
      tone={tone}
      footer={
        status.state === 'submitted' ? (
          <Link
            to={
              '/models/benchmark/detail?id=' +
              status.created.id +
              '&name=' +
              encodeURIComponent(status.created.name)
            }
            onClick={onNavigate}
          >
            {t('view')}
          </Link>
        ) : (
          canDeploy &&
          pending && (
            <>
              <Button size="large" disabled={!canRespond} onClick={cancel}>
                {actionText('cancel')}
              </Button>
              {onAdjust && (
                <Button
                  size="large"
                  disabled={!canRespond}
                  onClick={() => {
                    if (locked.current) return;
                    locked.current = true;
                    onAdjust();
                  }}
                >
                  {actionText('adjust')}
                </Button>
              )}
              <Button
                type="primary"
                size="large"
                loading={status.state === 'submitting'}
                onClick={confirm}
              >
                {t('confirm')}
              </Button>
            </>
          )
        )
      }
    >
      <ActionTarget
        label={t('target')}
        name={action.model_name}
        id={action.model_id}
      />
      <ActionMetadata
        items={[
          payload.name,
          payload.cluster_id != null && (
            <ActionCluster id={payload.cluster_id} />
          ),
          payload.model_instance_name,
          payload.profile,
          payload.target_mode
        ]}
      />
      <ActionFacts items={facts} />
      {pending && <ActionNotice type="info" title={t('impact')} />}
      {pending && status.state === 'pending' && status.error && (
        <ActionNotice type="error" title={status.error} showIcon />
      )}
      {superseded && status.state === 'pending' && (
        <Typography.Text type="secondary">
          {actionText('superseded')}
        </Typography.Text>
      )}
      {status.state === 'submitted' && (
        <ActionNotice type="success" title={t('resultPending')} />
      )}
      {payload.description && (
        <Typography.Text type="secondary">
          {payload.description}
        </Typography.Text>
      )}
      <ActionConfiguration config={payload} />
    </ActionCard>
  );
}
