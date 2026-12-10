import {
  announceModelChange,
  modelTenantKey
} from '@/pages/llmodels/model-changes';
import { Link, useIntl } from '@umijs/max';
import { Button, Typography } from 'antd';
import { useRef, useState } from 'react';
import {
  editedModelAction,
  evaluateModelAction,
  parseActionConfig
} from './action-edit';
import { ActionConfiguration, useActionEditor } from './action-editor';
import {
  ActionCard,
  ActionDetails,
  ActionMetadata,
  ActionNotice,
  ActionTarget,
  ModelActionSummary
} from './action-summary';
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
  retrySavedModelRestart,
  StaleModelAction,
  type SavedModelVersion
} from './model-action';
import { ActionChanges, modelActionChanges } from './model-action-changes';

export default function ModelActionCard({
  action: proposal,
  canDeploy,
  onNavigate,
  onReceipt,
  onAdjust,
  superseded = false,
  active = true
}: {
  action: ModelAction;
  canDeploy: boolean;
  onNavigate: () => void;
  onReceipt: (message: string, receipt: OperationReceipt) => void;
  onAdjust?: () => void;
  superseded?: boolean;
  active?: boolean;
}) {
  const intl = useIntl();
  const t = (id: string) =>
    intl.formatMessage({ id: `assistant.action.${id}` });
  const operation = proposal.type;
  const resume = proposal.resume_replicas != null;
  const [status, setStatus] = useState<
    | 'pending'
    | 'working'
    | 'workingRestart'
    | 'cancelled'
    | 'savedConfiguration'
    | 'submitted'
    | 'restartOutcomeUnknown'
    | 'changed'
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
  const [pendingRestart, setPendingRestart] = useState<{
    version: SavedModelVersion;
    tenant: string;
  }>();
  const [retrying, setRetrying] = useState(false);
  const [detail, setDetail] = useState('');
  const submitted = useRef(false);
  const retryLock = useRef(false);
  const source = proposal.patch ?? proposal.after;
  const canEdit =
    operation === 'update_model' &&
    !!proposal.expected_updated_at &&
    !!Object.keys(proposal.patch ?? {}).length;
  const editor = useActionEditor({
    initial: proposal,
    config: source,
    enabled: canEdit && canDeploy && !superseded && status === 'pending',
    parse: (text) =>
      editedModelAction(proposal, parseActionConfig(source, text, false)),
    evaluate: evaluateModelAction
  });
  const action = editor.preview;
  const name = `${action.model_name} (#${action.model_id})`;
  const changes = modelActionChanges(action, intl);
  const canConfirm =
    canDeploy && !superseded && status === 'pending' && editor.ready;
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

  const observe = (tenant: string, scope?: DeploymentScope) => {
    const observed = {
      configuration_fingerprint: scope?.configuration_fingerprint,
      restarting_since: scope?.restarting_since
    };
    setStatus('submitted');
    setTarget({
      id: action.model_id,
      tenant,
      mode: 'deployment',
      scope: observed
    });
    return observed;
  };

  const retryRestart = async () => {
    if (!canDeploy || superseded || !pendingRestart || retryLock.current)
      return;
    retryLock.current = true;
    setRetrying(true);
    const { version, tenant } = pendingRestart;
    try {
      const scope = await retrySavedModelRestart(action, version, tenant);
      setPendingRestart(undefined);
      setDetail('');
      announceModelChange(action.model_id, tenant);
      report('submitted', 'restart_model', observe(tenant, scope));
    } catch (error) {
      if (error instanceof StaleModelAction) {
        setPendingRestart(undefined);
        setDetail(t('changed'));
      } else {
        setDetail(getRequestError(error, t('failed')));
      }
      report('restartFailedAfterSave', 'restart_model');
    } finally {
      retryLock.current = false;
      setRetrying(false);
    }
  };

  const confirm = async (restart = false) => {
    const confirmed = editor.confirmed();
    if (!canConfirm || submitted.current || !confirmed) return;
    submitted.current = true;
    setStatus(restart ? 'workingRestart' : 'working');
    const { tenant } = editor;
    let saved: SavedModelVersion | undefined;
    try {
      const saveConfig = !resume || !!Object.keys(confirmed.patch ?? {}).length;
      const response = saveConfig
        ? await applyModelAction(confirmed, tenant)
        : undefined;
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
        saved = response;
        report('savedConfiguration');
      }
      let scope: DeploymentScope | undefined = response;
      if (resume) {
        if (tenant !== modelTenantKey()) throw new StaleModelAction();
        scope = await resumeSavedModel(confirmed, response, tenant);
        announceModelChange(action.model_id, tenant);
        report('resumeAccepted', 'scale_model', scope);
      }
      if (restart) {
        if (tenant !== modelTenantKey()) throw new StaleModelAction();
        scope = await restartSavedModel(
          action.model_id,
          response?.configuration_fingerprint
        );
        announceModelChange(action.model_id, tenant);
      }
      if (operation === 'update_model' && !restart && !resume) {
        setStatus('savedConfiguration');
      } else {
        const observed = observe(tenant, scope);
        if (!resume)
          report('submitted', restart ? 'restart_model' : operation, observed);
      }
    } catch (error) {
      const stale = error instanceof StaleModelAction;
      const reason = stale ? t('changed') : getRequestError(error, t('failed'));
      if (saved && restart) {
        setStatus('restartOutcomeUnknown');
        setDetail(reason);
        if (!stale && saved.updated_at)
          setPendingRestart({ version: saved, tenant });
        report('restartFailedAfterSave');
      } else {
        setStatus(stale && !saved ? 'changed' : 'failed');
        setDetail(
          saved
            ? `${t('resumeFailedAfterSave')} ${reason}`
            : stale
              ? ''
              : reason
        );
        report(saved ? 'resumeFailedAfterSave' : 'failed');
      }
    }
  };
  const saving = status === 'working' || status === 'workingRestart';
  const pending = !superseded && (status === 'pending' || saving);
  const restartOption =
    !resume && operation === 'update_model' && action.can_restart;
  const [badge, tone] = (
    {
      pending: superseded ? ['replaced', 'inactive'] : ['pending', 'warning'],
      working: ['working', 'transitioning'],
      workingRestart: ['working', 'transitioning'],
      cancelled: ['cancelled', 'inactive'],
      savedConfiguration: ['savedConfiguration', 'success'],
      submitted: ['submitted', 'transitioning'],
      deleting: ['deletionPending', 'transitioning'],
      removed: ['removed', 'success'],
      restartOutcomeUnknown: ['restartUnconfirmed', 'warning'],
      changed: ['outdated', 'warning'],
      failed: ['failedTitle', 'error']
    } as const
  )[status];
  const notice =
    status === 'deleting'
      ? {
          title: t('deleting'),
          description: deletionDetail,
          type: 'info' as const
        }
      : status === 'savedConfiguration' && action.can_restart
        ? { title: t('savedOnlyImpact'), type: 'success' as const }
        : status === 'failed' ||
            status === 'changed' ||
            status === 'restartOutcomeUnknown'
          ? {
              title: t(status),
              description: detail || undefined,
              type:
                status === 'failed' ? ('error' as const) : ('warning' as const)
            }
          : undefined;

  return (
    <ActionCard
      title={t(operation)}
      status={t(badge)}
      tone={tone}
      footer={
        status !== 'removed' && (
          <>
            <Link
              to={MODEL_DETAIL_PATH + '?id=' + action.model_id}
              onClick={onNavigate}
            >
              {t('details')}
            </Link>
            {status === 'deleting' && (
              <Button size="large" onClick={observation.refresh}>
                {t('refreshOutcome')}
              </Button>
            )}
            {canDeploy && !superseded && pendingRestart && (
              <Button
                size="large"
                type="primary"
                loading={retrying}
                onClick={retryRestart}
              >
                {t('retryRestart')}
              </Button>
            )}
            {canDeploy && pending && (
              <>
                <Button
                  size="large"
                  disabled={saving}
                  onClick={() => {
                    if (submitted.current) return;
                    submitted.current = true;
                    setStatus('cancelled');
                    report('cancelled');
                  }}
                >
                  {t('cancel')}
                </Button>
                {(canEdit || onAdjust) && (
                  <Button
                    size="large"
                    disabled={saving || (!canEdit && !canConfirm)}
                    onClick={() => {
                      if (submitted.current) return;
                      if (canEdit) {
                        editor.setOpen(true);
                        return;
                      }
                      submitted.current = true;
                      onAdjust?.();
                    }}
                  >
                    {t('adjust')}
                  </Button>
                )}
                <Button
                  type={restartOption ? 'default' : 'primary'}
                  danger={operation === 'delete_model'}
                  size="large"
                  loading={status === 'working'}
                  disabled={!editor.ready || status === 'workingRestart'}
                  onClick={() => confirm()}
                >
                  {t(
                    resume
                      ? Object.keys(action.patch ?? {}).length
                        ? 'saveAndResume'
                        : 'resume'
                      : restartOption
                        ? 'saveOnly'
                        : operation === 'update_model'
                          ? 'saveConfiguration'
                          : operation
                  )}
                </Button>
                {restartOption && (
                  <Button
                    type="primary"
                    size="large"
                    loading={status === 'workingRestart'}
                    disabled={!editor.ready || status === 'working'}
                    onClick={() => confirm(true)}
                  >
                    {t('saveAndRestart')}
                  </Button>
                )}
              </>
            )}
          </>
        )
      }
    >
      {observation.watch}
      <ActionTarget
        label={t('deploymentTarget')}
        name={action.model_name}
        id={action.model_id}
      />
      <ModelActionSummary
        action={action}
        active={active && status === 'pending' && !superseded}
      />
      <ActionMetadata
        items={[
          action.revision != null && [t('revision'), action.revision].join(' '),
          ...changes.current.map(({ label, value }) => [label, value].join(' '))
        ]}
      />
      <ActionChanges rows={changes.summary} />
      {!!changes.advancedFields.length && (
        <Typography.Text type="secondary">
          {t('fields')} · {changes.advancedFields.join(' · ')}
        </Typography.Text>
      )}
      {pending && (
        <ActionNotice
          type={
            operation === 'delete_model' ||
            operation === 'restart_model' ||
            restartOption
              ? 'warning'
              : 'info'
          }
          title={t(
            resume
              ? 'resumeImpact'
              : restartOption
                ? 'restart_model.impact'
                : operation + '.impact'
          )}
          description={restartOption ? t('savedOnlyImpact') : undefined}
        />
      )}
      {notice && <ActionNotice {...notice} />}
      {status === 'pending' && superseded && (
        <Typography.Text type="secondary">{t('superseded')}</Typography.Text>
      )}
      {target && (
        <>
          {resume && (
            <Typography.Text type="secondary">
              {t('resumeAccepted')}
            </Typography.Text>
          )}
          <DeploymentProgress
            target={target}
            active={active}
            onReceipt={onReceipt}
          />
        </>
      )}
      {operation === 'update_model' && Object.keys(source).length > 0 && (
        <ActionConfiguration
          config={action.patch ?? action.after}
          editor={canEdit ? editor : undefined}
        />
      )}
      {operation !== 'update_model' && !!changes.advanced.length && (
        <ActionDetails title={t('rawConfig')}>
          <ActionChanges rows={changes.advanced} />
        </ActionDetails>
      )}
      {!!action.usage_checks?.length && (
        <ActionDetails
          title={intl.formatMessage({ id: 'assistant.usageChecks' })}
        >
          {action.usage_checks.map((check) => (
            <Typography.Text key={check}>{check}</Typography.Text>
          ))}
        </ActionDetails>
      )}
    </ActionCard>
  );
}
