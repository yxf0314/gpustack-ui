import { Link, useIntl } from '@umijs/max';
import { Alert, Button, Card, Descriptions, Flex, Typography } from 'antd';
import { useRef, useState } from 'react';
import {
  deployAssistantModel,
  getRequestError,
  type AssistantAction
} from './api';

export const MODEL_DETAIL_PATH = '/models/deployments/detail';

export default function DeployModelCard({
  action,
  canDeploy,
  onNavigate
}: {
  action: AssistantAction;
  canDeploy: boolean;
  onNavigate: () => void;
}) {
  const intl = useIntl();
  const t = (id: string) => intl.formatMessage({ id });
  const submitted = useRef(false);
  const [deploying, setDeploying] = useState(false);
  const [createdId, setCreatedId] = useState<number>();
  const [error, setError] = useState('');
  const { payload } = action;
  const modelSource =
    payload.huggingface_repo_id ||
    payload.model_scope_model_id ||
    payload.ollama_library_model_name ||
    payload.local_path;

  const handleConfirm = async () => {
    if (!canDeploy || submitted.current) return;
    submitted.current = true;
    setDeploying(true);
    setError('');
    try {
      const model = await deployAssistantModel(payload);
      setCreatedId(model.id);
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
        {action.description && (
          <Typography.Text>{action.description}</Typography.Text>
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
        </Descriptions>
        {error && <Alert type="error" title={error} showIcon />}
        {createdId != null ? (
          <Alert
            type="success"
            title={t('assistant.deploy.created')}
            description={
              <Link
                to={`${MODEL_DETAIL_PATH}?id=${createdId}`}
                onClick={onNavigate}
              >
                {t('assistant.deploy.view')}
              </Link>
            }
            showIcon
          />
        ) : (
          canDeploy && (
            <Flex justify="end">
              <Button
                type="primary"
                size="small"
                loading={deploying}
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
