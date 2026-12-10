import { currentOrganizationIdAtom } from '@/atoms/user';
import { useModel } from '@umijs/max';
import { useAtomValue } from 'jotai';

export function useAssistantScope() {
  const { initialState } = useModel('@@initialState') || {};
  const userId = initialState?.currentUser?.id;
  const orgId = useAtomValue(currentOrganizationIdAtom);
  return userId == null ? undefined : JSON.stringify([userId, orgId]);
}
