import {
  announceModelChange,
  modelTenantKey
} from '@/pages/llmodels/model-changes';
import { Link, useIntl } from '@umijs/max';
import { Alert, Button, Card, Descriptions, Flex, Typography } from 'antd';
import { useRef, useState } from 'react';
import {
  deployAssistantModel,
  getRequestError,
  type DeployAction,
  type OperationReceipt
} from './api';

import type {
  DeploymentScope,
  DeploymentTarget
} from './deployment-observation';
import DeploymentProgress from './deployment-progress';

export const MODEL_DETAIL_PATH = '/models/deployments/detail';

export default function DeployModelCard({
  action,
  entryMessage,
  canDeploy,
  onNavigate,
  onReceipt,
  onCreated,
  active = true
}: {
  action: DeployAction;
  entryMessage: string;
  canDeploy: boolean;
  onNavigate: () => void;
  onReceipt?: (text: string, receipt?: OperationReceipt) => void;
  onCreated?: (target: DeploymentTarget) => void;
  active?: boolean;
}) {
  const intl = useIntl();
  const t = (id: string) => intl.formatMessage({ id });
  const submitted = useRef(false);
  const [deploying, setDeploying] = useState(false);
  const [target, setTarget] = useState<DeploymentTarget>();
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState('');
  const { payload } = action;
  const explanation = entryMessage.trim();
  const description =
    explanation && action.description.endsWith(`\n\n${explanation}`)
      ? action.description.split('\n', 1)[0]
      : action.description;
  const extraFields = [
    'huggingface_filename',
    'model_scope_file_path',
    'placement_strategy',
    'worker_selector',
    'gpu_selector',
    'gpu_type_selector',
    'cpu_offloading',
    'distributed_inference_across_workers',
    'env',
    'roles',
    'disaggregation',
    'gather',
    'extended_kv_cache',
    'speculative_config',
    'scaling_schedule'
  ].filter((field) => payload[field] != null);
  const modelSource =
    payload.huggingface_repo_id ||
    payload.model_scope_model_id ||
    payload.ollama_library_model_name ||
    payload.local_path;

  const handleConfirm = async () => {
    if (!canDeploy || submitted.current || action.evaluation_error) return;
    submitted.current = true;
    setDeploying(true);
    setError('');
    const tenant = modelTenantKey();
    try {
      const model = await deployAssistantModel(payload);
      const scope: DeploymentScope = {
        configuration_fingerprint: model.configuration_fingerprint,
        restarting_since: model.restarting_since
      };
      const created = {
        id: model.id,
        tenant,
        mode: 'deployment' as const,
        scope
      };
      setTarget(created);
      announceModelChange(model.id, tenant);
      onCreated?.(created);
      onReceipt?.(
        `${t('assistant.progress.submitted')} · ${payload.name} (#${model.id})`,
        {
          model_id: model.id,
          operation: 'deploy_model',
          state: 'submitted',
          ...scope
        }
      );
    } catch (error) {
      submitted.current = false;
      setError(getRequestError(error, t('assistant.deploy.error')));
    } finally {
      setDeploying(false);
    }
  };

  return (
    <Card size="small" title={action.title}>
      <Flex vertical gap="small">
        {description && (
          <Typography.Text style={{ whiteSpace: 'pre-wrap' }}>
            {description}
          </Typography.Text>
        )}
        <Descriptions size="small" column={1}>
          <Descriptions.Item label={t('models.table.name')}>
            {payload.name}
          </Descriptions.Item>
          {modelSource && modelSource !== payload.name && (
            <Descriptions.Item label={t('models.form.source')}>
              {modelSource}
            </Descriptions.Item>
          )}
          <Descriptions.Item label={t('clusters.title')}>
            {payload.cluster_id == null ? '-' : `#${payload.cluster_id}`}
          </Descriptions.Item>
          <Descriptions.Item label={t('models.form.backend')}>
            {[payload.backend, payload.backend_version]
              .filter(Boolean)
              .join(' ') || '-'}
          </Descriptions.Item>
          {payload.backend_parameters &&
            payload.backend_parameters.length > 0 && (
              <Descriptions.Item label={t('models.form.backend_parameters')}>
                <Flex vertical>
                  {payload.backend_parameters.map((parameter, index) => (
                    <Typography.Text
                      key={index}
                      code
                      style={{ overflowWrap: 'anywhere' }}
                    >
                      {parameter}
                    </Typography.Text>
                  ))}
                </Flex>
              </Descriptions.Item>
            )}
          {payload.replicas != null && (
            <Descriptions.Item label={t('models.form.replicas')}>
              {payload.replicas}
            </Descriptions.Item>
          )}
          {extraFields.map((field) => (
            <Descriptions.Item key={field} label={field}>
              {JSON.stringify(payload[field], (key, value) =>
                key === 'env' && value && typeof value === 'object'
                  ? Object.fromEntries(
                      Object.keys(value).map((envKey) => [envKey, '••••••'])
                    )
                  : value
              )}
            </Descriptions.Item>
          ))}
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
        {!target && !cancelled && (
          <Alert
            type={action.evaluation_error ? 'warning' : 'info'}
            title={t('assistant.progress.downloadUnverified')}
            description={action.evaluation_error}
          />
        )}
        {error && <Alert type="error" title={error} showIcon />}
        {target ? (
          <Flex vertical gap="small">
            <Typography.Text>
              {t('assistant.progress.submitted')}
            </Typography.Text>
            <DeploymentProgress
              target={target}
              active={active}
              onReceipt={onReceipt}
            />
            <Link
              to={`${MODEL_DETAIL_PATH}?id=${target.id}`}
              onClick={onNavigate}
            >
              {t('assistant.deploy.view')}
            </Link>
          </Flex>
        ) : cancelled ? (
          <Alert type="info" title={t('assistant.action.cancelled')} />
        ) : (
          canDeploy && (
            <Flex justify="end" gap="small">
              <Button
                size="small"
                disabled={deploying}
                onClick={() => {
                  submitted.current = true;
                  setCancelled(true);
                  onReceipt?.(
                    `${action.title} · ${t('assistant.action.cancelled')}`
                  );
                }}
              >
                {t('assistant.action.cancel')}
              </Button>
              <Button
                type="primary"
                size="small"
                loading={deploying}
                disabled={!!action.evaluation_error}
                onClick={handleConfirm}
              >
                {t('assistant.deploy.confirm')}
              </Button>
            </Flex>
          )
        )}
      </Flex>
    </Card>
  );
}
