import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  MinusCircleOutlined,
  RightOutlined
} from '@ant-design/icons';
import { useIntl } from '@umijs/max';
import { Button, Flex, Spin, Typography } from 'antd';
import { useId, useState } from 'react';
import styles from './tool-activity.module.less';

export type ToolStep = {
  type: 'tool';
  data: string;
  ok?: boolean;
  error?: string;
  retryable?: boolean;
};

type ActivityStep = ToolStep & { previousErrors: (string | undefined)[] };

function mergeSteps(steps: ToolStep[]): ActivityStep[] {
  const merged: ActivityStep[] = [];
  for (const step of steps) {
    const previous = merged.at(-1);
    if (previous?.data === step.data && previous.ok === false) {
      merged[merged.length - 1] = {
        ...step,
        previousErrors: [...previous.previousErrors, previous.error]
      };
    } else {
      merged.push({ ...step, previousErrors: [] });
    }
  }
  return merged;
}

function stepStatus(
  step: ActivityStep,
  running: boolean,
  last: boolean
): keyof typeof stepIcons {
  if (step.ok === true) return 'succeeded';
  if (step.ok === false) {
    return running && last && step.retryable ? 'retrying' : 'failed';
  }
  if (step.previousErrors.length) return running ? 'retrying' : 'failed';
  return running ? 'running' : 'unfinished';
}

const stepIcons = {
  succeeded: <CheckCircleOutlined />,
  failed: <CloseCircleOutlined />,
  running: <Spin size="small" />,
  retrying: <Spin size="small" />,
  unfinished: <MinusCircleOutlined />
};

const stepMessages = {
  succeeded: 'toolSucceeded',
  failed: 'toolFailed',
  running: 'activity.stepRunning',
  retrying: 'activity.retrying',
  unfinished: 'activity.unfinished'
};

export default function ToolActivity({
  steps,
  running,
  stopped
}: {
  steps: ToolStep[];
  running: boolean;
  stopped: boolean;
}) {
  const intl = useIntl();
  const t = (id: string) => intl.formatMessage({ id: 'assistant.' + id });
  const listId = useId();
  const [expanded, setExpanded] = useState<boolean>();
  const [detail, setDetail] = useState<number>();
  const activity = mergeSteps(steps).map((step, index, merged) => ({
    ...step,
    status: stepStatus(step, running, index === merged.length - 1)
  }));
  const failed = activity.some((step) => step.status === 'failed');
  const open = expanded ?? (running || failed);
  const complete = activity.every((step) => step.status === 'succeeded');
  const summary = running
    ? t('activity.running')
    : stopped
      ? t('activity.stopped')
      : failed
        ? t('activity.failed')
        : intl.formatMessage(
            {
              id: complete
                ? 'assistant.activity.completed'
                : 'assistant.activity.recorded'
            },
            { count: activity.length }
          );

  return (
    <section className={styles.activity} aria-label={t('executionSteps')}>
      <Button
        type="text"
        block
        className={styles.summary}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setExpanded(!open)}
      >
        <Flex
          align="center"
          justify="space-between"
          wrap
          gap="small"
          className={styles.label}
        >
          <Typography.Text strong>{t('executionSteps')}</Typography.Text>
          <Flex align="center" gap="small">
            <Typography.Text
              type={failed && !running ? 'danger' : 'secondary'}
              role="status"
            >
              {summary}
            </Typography.Text>
            <RightOutlined rotate={open ? 90 : 0} aria-hidden />
          </Flex>
        </Flex>
      </Button>
      <ol id={listId} className={styles.steps} hidden={!open}>
        {open &&
          activity.map((step, index) => {
            const { status, previousErrors } = step;
            const key = 'assistant.tools.' + step.data;
            const label = Object.hasOwn(intl.messages, key)
              ? intl.formatMessage({ id: key })
              : t('activity.genericStep');
            const detailId = listId + '-' + index;
            const detailOpen = detail === index;
            return (
              <li key={index} className={styles.step}>
                <Flex gap="small" align="start">
                  <span
                    className={styles.marker}
                    data-status={status}
                    aria-hidden
                  >
                    {stepIcons[status]}
                  </span>
                  <Flex vertical className={styles.stepBody}>
                    <Button
                      type="text"
                      block
                      className={styles.stepButton}
                      aria-expanded={detailOpen}
                      aria-controls={detailId}
                      onClick={() => setDetail(detailOpen ? undefined : index)}
                    >
                      <Flex
                        justify="space-between"
                        align="center"
                        wrap
                        gap="small"
                        className={styles.label}
                      >
                        <Typography.Text>{label}</Typography.Text>
                        <Flex gap="small" align="center">
                          <Typography.Text
                            type="secondary"
                            className={styles.status}
                          >
                            {t(stepMessages[status])}
                          </Typography.Text>
                          <RightOutlined
                            rotate={detailOpen ? 90 : 0}
                            aria-hidden
                          />
                        </Flex>
                      </Flex>
                    </Button>
                    {status === 'failed' && step.error && (
                      <Typography.Text type="danger" className={styles.failure}>
                        {step.error}
                      </Typography.Text>
                    )}
                    {previousErrors.length > 0 && (
                      <Typography.Text
                        type="secondary"
                        className={styles.retries}
                      >
                        {intl.formatMessage(
                          { id: 'assistant.activity.retries' },
                          { count: previousErrors.length }
                        )}
                      </Typography.Text>
                    )}
                    <div
                      id={detailId}
                      className={styles.detail}
                      hidden={!detailOpen}
                    >
                      {detailOpen && (
                        <Flex vertical gap="small">
                          <Flex align="baseline" wrap gap="small">
                            <Typography.Text type="secondary">
                              {t('activity.toolName')}
                            </Typography.Text>
                            <Typography.Text code>{step.data}</Typography.Text>
                          </Flex>
                          {previousErrors.map(
                            (error, index) =>
                              error && (
                                <Typography.Text key={index} type="secondary">
                                  {error}
                                </Typography.Text>
                              )
                          )}
                          {status === 'retrying' && step.error && (
                            <Typography.Text type="secondary">
                              {step.error}
                            </Typography.Text>
                          )}
                        </Flex>
                      )}
                    </div>
                  </Flex>
                </Flex>
              </li>
            );
          })}
      </ol>
    </section>
  );
}
