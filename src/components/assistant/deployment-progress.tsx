import { useIntl } from '@umijs/max';
import { Alert, Button, Flex, Typography } from 'antd';
import { useEffect, useRef } from 'react';
import type { OperationReceipt } from './api';
import {
  useDeploymentObservation,
  type DeploymentTarget
} from './deployment-observation';

export default function DeploymentProgress({
  target,
  active,
  onReceipt
}: {
  target: DeploymentTarget;
  active: boolean;
  onReceipt?: (message: string, receipt: OperationReceipt) => void;
}) {
  const intl = useIntl();
  const t = (id: string) =>
    intl.formatMessage({ id: `assistant.progress.${id}` });
  const { check, timedOut, refresh, watch } = useDeploymentObservation(
    target,
    active
  );
  const kind = check?.kind ?? 'checking';
  const unrelated = kind === 'superseded' || kind === 'scopeUnknown';
  const failed =
    kind === 'missing' || kind === 'forbidden' || kind === 'unavailable';
  const progress = check && 'instances' in check ? check : undefined;
  const lastReceipt = useRef('');
  useEffect(() => {
    if (!active || !check || !onReceipt) return;
    const terminal = [
      'ready',
      'paused',
      'missing',
      'forbidden',
      'stale',
      'superseded',
      'scopeUnknown'
    ].includes(kind);
    if (!terminal && kind !== 'blocked' && !timedOut) return;
    const conditions = progress?.instances
      .filter((instance) => instance.state_message)
      .map(
        (instance) =>
          `#${instance.id}: ${instance.state_message?.slice(0, 500)}`
      )
      .join(' · ');
    const receipt = [
      `#${target.id}`,
      t(kind),
      progress?.message?.slice(0, 500),
      conditions,
      kind === 'ready' && t('inferenceUnverified'),
      timedOut && t('observationPaused')
    ]
      .filter(Boolean)
      .join(' · ');
    if (lastReceipt.current === receipt) return;
    lastReceipt.current = receipt;
    onReceipt(receipt, {
      model_id: target.id,
      operation: 'observe',
      state: kind,
      ...target.scope
    });
  }, [active, check, kind, progress, timedOut, target, onReceipt]);
  return (
    <Flex gap="small" vertical>
      {watch}
      <Alert
        showIcon
        type={
          failed
            ? 'error'
            : kind === 'blocked' || kind === 'stale' || unrelated
              ? 'warning'
              : kind === 'ready'
                ? 'success'
                : 'info'
        }
        title={t(kind)}
        description={
          progress && (
            <Flex gap="small" vertical>
              <Typography.Text>
                {progress.ready}/{progress.replicas} {t('replicas')}
              </Typography.Text>
              {progress.message && (
                <Typography.Text>{progress.message}</Typography.Text>
              )}
              {kind === 'ready' && (
                <Typography.Text>{t('inferenceUnverified')}</Typography.Text>
              )}
              {progress.instances.map((instance) => (
                <div key={instance.id}>
                  <Typography.Text strong>
                    {instance.name} · #{instance.id}
                  </Typography.Text>
                  <Typography.Text type="secondary">
                    {' '}
                    · {instance.state}
                    {instance.state === 'downloading' &&
                    instance.download_progress != null
                      ? ` · ${Math.round(instance.download_progress)}%`
                      : ''}
                  </Typography.Text>
                  {instance.state_message && (
                    <div
                      style={{
                        whiteSpace: 'pre-wrap',
                        overflowWrap: 'anywhere'
                      }}
                    >
                      {instance.state_message}
                    </div>
                  )}
                </div>
              ))}
            </Flex>
          )
        }
      />
      {timedOut && (
        <Typography.Text type="secondary">
          {t('observationPaused')}
        </Typography.Text>
      )}
      {!unrelated && (
        <div>
          <Button size="small" onClick={refresh}>
            {t('checkAgain')}
          </Button>
        </div>
      )}
    </Flex>
  );
}
