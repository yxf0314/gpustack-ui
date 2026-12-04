import { useLocation } from '@umijs/max';
import { atom, useAtomValue, useSetAtom } from 'jotai';
import { useEffect, useId } from 'react';
import type { ChatContext } from './api';

type ResourceContext = Omit<ChatContext, 'path' | 'title' | 'deployment_id'> & {
  captured_at?: string;
  restart?: string;
};
type PublishedContext = { route: string; context: ResourceContext };

const pageContextsAtom = atom<Record<string, PublishedContext>>({});
const excerptAtom = atom<PublishedContext | undefined>(undefined);

function useContextRoute() {
  const location = useLocation();
  return JSON.stringify([location.pathname, location.search, location.key]);
}

export function usePublishAssistantContext(context?: ResourceContext) {
  const id = useId();
  const route = useContextRoute();
  const publish = useSetAtom(pageContextsAtom);
  const serialized = context && JSON.stringify(context);
  useEffect(() => {
    if (!serialized) return;
    publish((previous) => ({
      ...previous,
      [id]: { route, context: JSON.parse(serialized) }
    }));
    return () => publish(({ [id]: _removed, ...remaining }) => remaining);
  }, [id, route, serialized, publish]);
}

export function useAttachAssistantExcerpt() {
  const route = useContextRoute();
  const attach = useSetAtom(excerptAtom);
  return (context: ResourceContext) => attach({ route, context });
}

export function useAssistantPageContext() {
  const { pathname } = useLocation();
  const route = useContextRoute();
  const contexts = useAtomValue(pageContextsAtom);
  const excerpt = useAtomValue(excerptAtom);
  const clearExcerpt = useSetAtom(excerptAtom);
  const active = Object.values(contexts).filter((item) => item.route === route);
  const resource =
    excerpt?.route === route
      ? excerpt.context
      : (
          active.find((item) => item.context.resource === 'instance') ??
          active.at(-1)
        )?.context;
  return {
    context: {
      path: pathname.slice(0, 256),
      title: document.title.slice(0, 160),
      ...resource
    },
    clearExcerpt: () =>
      clearExcerpt((current) => (current === excerpt ? undefined : current))
  };
}
