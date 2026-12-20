import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  experimental_InfoList as InfoList,
  experimental_ThreadContextCardRow as CardRow,
  experimental_ThreadStatusGlyph as StatusGlyph,
  experimental_ThreadTitleText as Title,
  experimental_resolveThreadStatus as resolveStatus,
  experimental_useSidebarThreads,
  useBbNavigate, useSettings, useSidebarThreadDraft, useSidebarThreadRowStatus,
  type ExperimentalThreadContextCardProps as Props, type PluginSidebarThread as Thread,
} from "@get-bb/plugin-sdk/app";
import { createTranslator, resolveLocale, type Translator } from "@/lib/i18n";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { parseSettings } from "@/lib/settings";
import { shortChatTime } from "@/lib/time";
import { beforeOpen } from "@/lib/visits";
import { useNow } from "@/hooks/use-now";
import { ChildArchiveAction, ChildCheckout } from "./child-checkout";
import { SidebarArchiveReview } from "./child-archive";
import { Icon } from "./ui/icon";

// BB 0.52 offers a whole section slot but no action slot on native child rows.
// Locate the single core list *in this card*. Its heading, count and disclosure
// belong to BB. No title or position is ever used to identify a thread.
function nativeList(card: Element) {
  const lists = card.querySelectorAll<HTMLUListElement>(
    ':scope > [data-thread-context-card-section] > [data-thread-context-card-body] > ' +
    '[data-bb-plugin="bb--core"] > section[aria-label="Child threads"] > div[id] > ul',
  );
  const list = lists[0];
  if (lists.length !== 1 || !list?.querySelector(
    ":scope > li > [data-thread-context-card-row-frame] > button[data-thread-context-card-row]",
  )) return null;
  return list;
}

export function ChildContextSection(props: Props) {
  const { values } = useSettings();
  if (values?.childArchiveBar === false) return null;
  return <ChildCard key={props.projectId + "/" + props.threadId} {...props} />;
}

function ChildCard({ projectId, threadId, environment }: Props) {
  const marker = useRef<HTMLSpanElement>(null);
  const [list, setList] = useState<HTMLUListElement | null>(null);
  const [review, setReview] = useState<{ id: string; opener: HTMLButtonElement }>();
  const scope = usePortalScopeProps();
  const filter = useMemo(() => ({ experimental_projectFilter: { projectId, parentThreadId: threadId } }),
    [projectId, threadId]);
  const { threads, status } = experimental_useSidebarThreads(filter);
  const children = threads.filter(t => t.parentThreadId === threadId &&
    !t.isArchived && !t.isHidden && t.originKind === null);
  const eligible = status === "ready" && children.length > 0;

  useLayoutEffect(() => {
    const card = marker.current?.closest("[data-thread-context-card-section]")?.parentElement;
    if (!eligible || !card || typeof MutationObserver === "undefined") { setList(null); return; }
    const update = () => setList(nativeList(card));
    update();
    const observer = new MutationObserver(update);
    observer.observe(card, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [eligible]);

  // Only hide the original while our portal is mounted. Collapse, a changed
  // host layout, failed reads and plugin unload all return control to BB.
  const target = eligible ? list?.parentElement : null;
  useLayoutEffect(() => {
    if (!list || !target) return;
    const previous = list.hidden;
    list.hidden = true;
    return () => { list.hidden = previous; };
  }, [list, target]);

  const restoreFocus = () => {
    if (!review) return;
    const button = review.opener.isConnected ? review.opener :
      target?.querySelector<HTMLButtonElement>("[data-sp-children] [data-thread-context-card-row]") ??
      target?.closest("section")?.querySelector<HTMLButtonElement>("button");
    if (button?.isConnected && !button.closest("[inert], [aria-hidden=true]"))
      button.focus({ preventScroll: true });
  };
  return <>
    <span hidden data-bb-plugin-root="" ref={marker} />
    {target && createPortal(
      <div data-sp-children="" data-bb-plugin-root="" data-bb-plugin={scope["data-bb-plugin"]}>
        <ChildList rows={children} parentEnvironment={environment?.id ?? null}
          open={(id, opener) => setReview({ id, opener })} />
      </div>, target)}
    {review && <SidebarArchiveReview threadId={threadId} projectId={projectId} childId={review.id}
      restoreFocus={restoreFocus} close={() => setReview(undefined)} />}
  </>;
}

function ChildList({ rows, parentEnvironment, open }: {
  rows: Thread[]; parentEnvironment: string | null;
  open: (id: string, opener: HTMLButtonElement) => void;
}) {
  const { values } = useSettings();
  const language = parseSettings(values).language;
  const i18n = useMemo(() => createTranslator(resolveLocale(language, navigator.languages)), [language]);
  const now = useNow(30_000);
  return <InfoList items={rows} limit={4} getKey={row => row.id} renderItem={row =>
    <li className="list-none">
      <ChildRow row={row} parentEnvironment={parentEnvironment} i18n={i18n} now={now}
        open={opener => open(row.id, opener)} />
    </li>} />;
}

function ChildRow({ row, parentEnvironment, i18n, now, open }: {
  row: Thread; parentEnvironment: string | null; i18n: Translator; now: number;
  open: (opener: HTMLButtonElement) => void;
}) {
  const navigate = useBbNavigate();
  const { hasUnsubmittedDraft } = useSidebarThreadDraft(row.id);
  const rowStatus = useSidebarThreadRowStatus(row.id);
  const { indicator } = resolveStatus({ thread: row, hiddenThreads: [], hasUnsubmittedDraft, rowStatus });
  return <ChildCheckout row={row} parentEnvironment={parentEnvironment}>{badge => <CardRow
    leading={indicator === "none" && !rowStatus ? <Icon name="ChildThread" aria-hidden />
      : <StatusGlyph indicator={indicator} rowStatus={rowStatus} size="compact" />}
    label={<span className="sp-context-child">
      <span className="truncate"><Title title={row.displayTitle} /></span>
      {badge}
    </span>}
    title={row.displayTitle}
    trailing={<time title={new Date(row.updatedAt).toLocaleString()}>{shortChatTime(row.updatedAt, now, i18n)}</time>}
    onClick={() => { beforeOpen(row); navigate.toThread(row.id); }}
    action={<ChildArchiveAction row={row} onClick={event => open(event.currentTarget)} />}
  />}</ChildCheckout>;
}
