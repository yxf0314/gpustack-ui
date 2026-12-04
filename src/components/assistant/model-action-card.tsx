import {
  announceModelChange,
  modelTenantKey
} from '@/pages/llmodels/model-changes';
import { Link, useIntl } from '@umijs/max';
import { Alert, Button, Card, Descriptions, Flex } from 'antd';
import { useRef, useState } from 'react';
import {
  getRequestError,
  type ModelAction,
  type OperationReceipt
} from './api';
import { MODEL_DETAIL_PATH } from './deploy-model-card';
import {
  useDeploymentObservation,
  type DeploymentScope,
  type DeploymentTarget
} from './deployment-observation';
import DeploymentProgress from './deployment-progress';
import {
  applyModelAction,
  restartSavedModel,
  resumeSavedModel,
  StaleModelAction
} from './model-action';
import { modelActionChanges } from './model-action-changes';

export default function ModelActionCard({
  action,
  canDeploy,
  onNavigate,
  onReceipt,
  active = true
}: {
  action: ModelAction;
  canDeploy: boolean;
  onNavigate: () => void;
  onReceipt: (message: string, receipt: OperationReceipt) => void;
  active?: boolean;
}) {
  const intl = useIntl();
  const t = (id: string) =>
    intl.formatMessage({ id: `assistant.action.${id}` });
  const operation = action.type;
  const resume = action.resume_replicas != null;
  const [status, setStatus] = useState<
    | 'pending'
    | 'working'
    | 'cancelled'
    | 'submitted'
    | 'failed'
    | 'deleting'
    | 'removed'
  >('pending');
  const [deletion, setDeletion] = useState<{
    id: number;
    tenant: string;
    mode: 'deletion';
  }>();
  const [target, setTarget] = useState<DeploymentTarget>();
  const [detail, setDetail] = useState('');
  const submitted = useRef(false);
  const name = `${action.model_name} (#${action.model_id})`;
  const report = (state: string, type = operation, scope?: DeploymentScope) =>
    onReceipt(`${t(type)} · ${name} · ${t(state)}`, {
      model_id: action.model_id,
      operation: type,
      state,
      ...scope
    });

  const onRemoved = ({ id, tenant }: { id: number; tenant: string }) => {
    setStatus('removed');
    setDeletion(undefined);
    setDetail('');
    announceModelChange(id, tenant);
    report('removed');
  };
  const observation = useDeploymentObservation(
    deletion,
    active && status === 'deleting',
    onRemoved
  );
  const deletionDetail = observation.timedOut
    ? intl.formatMessage({ id: 'assistant.progress.observationPaused' })
    : observation.check?.kind === 'unavailable' ||
        observation.check?.kind === 'forbidden'
      ? intl.formatMessage({
          id: `assistant.progress.${observation.check.kind}`
        })
      : undefined;

  const confirm = async (restart = false) => {
    if (!canDeploy || submitted.current) return;
    submitted.current = true;
    setStatus('working');
    const tenant = modelTenantKey();
    let saved = false;
    try {
      const saveConfig = !resume || !!Object.keys(action.patch ?? {}).length;
      const response = saveConfig ? await applyModelAction(action) : undefined;
      if (operation === 'delete_model' && response?.status !== 202) {
        onRemoved({ id: action.model_id, tenant });
        return;
      }
      announceModelChange(action.model_id, tenant);
      if (operation === 'delete_model') {
        setStatus('deleting');
        setDeletion({ id: action.model_id, tenant, mode: 'deletion' });
        report('deleting');
        return;
      }
      if (operation === 'update_model' && saveConfig) {
        saved = true;
        report('savedConfiguration');
      }
      let scope: DeploymentScope | undefined = response;
      if (resume) {
        if (tenant !== modelTenantKey()) throw new StaleModelAction();
        scope = await resumeSavedModel(action, response);
        announceModelChange(action.model_id, tenant);
        report('resumeAccepted', 'scale_model', scope);
      }
      if (restart) {
        if (tenant !== modelTenantKey()) throw new StaleModelAction();
        scope = await restartSavedModel(action.model_id);
        announceModelChange(action.model_id, tenant);
      }
      setStatus('submitted');
      const observed = {
        configuration_fingerprint: scope?.configuration_fingerprint,
        restarting_since: scope?.restarting_since
      };
      setTarget({
        id: action.model_id,
        tenant,
        mode: 'deployment',
        scope: observed
      });
      if (resume) {
        setDetail(t('resumeAccepted'));
      } else if (operation !== 'update_model' || restart) {
        report('submitted', restart ? 'restart_model' : operation, observed);
      } else {
        setDetail(t('savedConfiguration'));
      }
    } catch (error) {
      const reason =
        error instanceof StaleModelAction
          ? t('changed')
          : getRequestError(error, t('failed'));
      setStatus('failed');
      const failure = resume
        ? 'resumeFailedAfterSave'
        : 'restartFailedAfterSave';
      setDetail(saved ? `${t(failure)} ${reason}` : reason);
      report(saved ? failure : 'failed');
    }
  };
  return (
    <Card size="small" title={t(operation)}>
      <Flex vertical gap="small">
        {observation.watch}
        <Descriptions size="small" column={1}>
          <Descriptions.Item label={t('target')}>{name}</Descriptions.Item>
          {action.revision != null && (
            <Descriptions.Item label={t('revision')}>
              {action.revision}
            </Descriptions.Item>
          )}
          {modelActionChanges(action, intl)}
        </Descriptions>
        {!!action.usage_checks?.length && (
          <details>
            <summary>
              {intl.formatMessage({ id: 'assistant.usageChecks' })}
            </summary>
            <ul>
              {action.usage_checks.map((check) => (
                <li key={check}>{check}</li>
              ))}
            </ul>
          </details>
        )}
        <span>{t(resume ? 'resumeImpact' : `${operation}.impact`)}</span>
        {status !== 'pending' && status !== 'working' && (
          <Alert
            type={
              status === 'failed'
                ? 'error'
                : status === 'removed'
                  ? 'success'
                  : 'info'
            }
            title={t(status)}
            description={deletionDetail || detail || undefined}
          />
        )}
        {target && (
          <DeploymentProgress
            target={target}
            active={active}
            onReceipt={onReceipt}
          />
        )}
        <Flex gap="small" align="center" justify="end" wrap>
          {status !== 'removed' && (
            <Link
              to={`${MODEL_DETAIL_PATH}?id=${action.model_id}`}
              onClick={onNavigate}
            >
              {t('details')}
            </Link>
          )}
          {status === 'deleting' && (
            <Button size="small" onClick={observation.refresh}>
              {t('refreshOutcome')}
            </Button>
          )}
          {canDeploy && (status === 'pending' || status === 'working') && (
            <>
              <Button
                size="small"
                disabled={status === 'working'}
                onClick={() => {
                  submitted.current = true;
                  setStatus('cancelled');
                  report('cancelled');
                }}
              >
                {t('cancel')}
              </Button>
              <Button
                type="primary"
                danger={operation === 'delete_model'}
                size="small"
                loading={status === 'working'}
                onClick={() => confirm()}
              >
                {t(
                  resume
                    ? Object.keys(action.patch ?? {}).length
                      ? 'saveAndResume'
                      : 'resume'
                    : operation === 'update_model' && action.can_restart
                      ? 'saveOnly'
                      : 'confirm'
                )}
              </Button>
              {!resume &&
                operation === 'update_model' &&
                action.can_restart && (
                  <Button
                    size="small"
                    loading={status === 'working'}
                    onClick={() => confirm(true)}
                  >
                    {t('saveAndRestart')}
                  </Button>
                )}
            </>
          )}
        </Flex>
      </Flex>
    </Card>
  );
}
