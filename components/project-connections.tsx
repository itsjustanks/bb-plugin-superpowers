import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBbNavigate, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import type { ProjectConnections as Inventory, ProjectConnection, Override } from "@/lib/project-home";
import { MCP_GATEWAY, readProjectSources } from "@/lib/project-sources";
import { ProjectChatOptions } from "./project-chat-options";
import { projectFetch } from "./project-requests";
import { Icon } from "./ui/icon";
import "./project-connections.css";

const state = (on: boolean) => on ? "On" : "Off";
const decision = (override: Override) => override === null ? "Inherit default" : "Set " + override;
type Review = { row: ProjectConnection; next: Override; opener: HTMLSelectElement };
type Props = { projectId: string; name: string; personal: boolean; threads: Thread[] };
type Failure = "unavailable" | "experiment-off";

export function ProjectConnections(props: Props) {
  // A project switch must discard the review and its inventory together.
  return <Connections key={JSON.stringify([props.projectId, props.personal])} {...props}/>;
}

function Connections({ projectId, name, personal, threads }: Props) {
  const nav = useBbNavigate();
  const [data, show] = useState<Inventory | Failure>();
  const [attempt, tryAgain] = useState(0);
  const [chatRevision, refreshChat] = useState(0);
  const [review, choose] = useState<Review>();
  const [saving, busy] = useState(false);
  const [notice, report] = useState("");
  const mounted = useRef(false);
  const write = useRef<AbortController | null>(null);
  const confirm = useRef<HTMLDivElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const inventory = typeof data === "object" ? data : undefined;

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      write.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (personal) return;
    const controller = new AbortController();
    const { signal } = controller;
    void projectFetch({ action: "connections", projectId }, signal)
      .then(result => { if (!signal.aborted) show(result); })
      .catch(error => {
        if (!signal.aborted) show(error instanceof Error && error.message === "424" ? "experiment-off" : "unavailable");
      });
    return () => controller.abort();
  }, [projectId, attempt, personal]);

  useLayoutEffect(() => { if (review) confirm.current?.focus(); }, [review]);

  function refresh() {
    if (review || data === undefined) return;
    report("");
    show(undefined);
    tryAgain(n => n + 1);
    refreshChat(n => n + 1);
  }

  function close(opener?: HTMLSelectElement) {
    choose(undefined);
    requestAnimationFrame(() => {
      if (mounted.current) (opener?.isConnected ? opener : refreshButton.current)?.focus({ preventScroll: true });
    });
  }

  async function apply(change: Review) {
    if (personal || !mounted.current || write.current || change !== review || !inventory?.rows.includes(change.row)) return;
    const controller = new AbortController();
    write.current = controller;
    const { signal } = controller;
    busy(true);
    const { row, next } = change;
    try {
      const result = await projectFetch({
        action: "set", projectId, connection: row.id, override: next, expected: row.revision,
      }, signal);
      if (signal.aborted) return;
      const updated = result.rows.find(item => item.id === row.id);
      if (!updated || updated.override !== next) throw new Error("Unconfirmed change.");
      show(result);
      refreshChat(n => n + 1);
      report(row.name + " is " + state(updated.on).toLowerCase() + " for " + name + ".");
      close(change.opener);
    } catch (error) {
      if (signal.aborted) return;
      show("unavailable");
      refreshChat(n => n + 1);
      report(error instanceof Error && error.message === "409"
        ? "Access changed after this review. Refresh to see the current setting."
        : "Couldn’t confirm the change. Refresh to check BB’s current setting.");
      close();
    } finally {
      write.current = null;
      if (mounted.current && !signal.aborted) busy(false);
    }
  }

  const experimentOff = data === "experiment-off";
  return <div className="sp-pr-panels sp-project-mcp">
    <section className="sp-pr-block" aria-label="MCP connections">
      <div className="sp-pr-title">
        <h3>MCP connections</h3>
        {experimentOff
          ? <a className="sp-pr-link" href={nav.experimental_settingsHref({ section: "experiments" })}>Open experiments <Icon name="ArrowUpRight"/></a>
          : <button type="button" className="sp-pr-link" onClick={() => nav.experimental_toPluginManagement(MCP_GATEWAY)}>
            Manage MCPs in BB <Icon name="ArrowUpRight"/>
          </button>}
      </div>
      {personal ? <p>Personal chats inherit user defaults unless a chat has its own rule. Use BB’s MCP manager to see the defaults.</p> :
        <>
          <div className="sp-pr-title">
            <p>Projects inherit the user’s Gateway defaults. A project rule changes access here. Chat rules take priority.</p>
            <button ref={refreshButton} type="button" aria-label="Refresh connections" disabled={!!review || data === undefined}
              onClick={refresh}><Icon name="ArrowReloadHorizontal"/></button>
          </div>
          {data === undefined && <p role="status">Checking BB Gateway…</p>}
          {experimentOff && <p role="status">Enable MCP Gateway in BB’s Experiments to manage project access.</p>}
          {data === "unavailable" && <p role="alert">{notice || "Project access is unavailable. Check MCP connections in BB."}</p>}
          {inventory && !inventory.rows.length && <p>No Gateway connections available for this project.</p>}
          {inventory && notice && <p role="status">{notice}</p>}
          {!!inventory?.rows.length && <ul className="sp-pr-apps">
            {inventory.rows.map(row => <li key={row.id}>
              <div className="sp-pr-connection">
                <div>
                  <strong>{row.name}</strong>
                  <small>Connection default · {state(row.enabled)}</small>
                  <small>{row.override === null ? "Inherited here" : "Project override · " + state(row.override === "on")}</small>
                </div>
                <span data-on={row.on}>{state(row.on)} for project</span>
                <select aria-label={row.name + " project access"}
                  value={review?.row === row ? review.next ?? "" : row.override ?? ""}
                  disabled={!!review} onChange={e => {
                    const next = e.currentTarget.value;
                    if (review || (next !== "" && next !== "on" && next !== "off") || (next || null) === row.override) return;
                    report("");
                    choose({ row, next: next || null, opener: e.currentTarget });
                  }}>
                  <option value="">Inherit default</option>
                  <option value="on">Set on</option>
                  <option value="off">Set off</option>
                </select>
              </div>
              {review?.row === row && <div ref={confirm} tabIndex={-1} className="sp-pr-review" role="group"
                aria-label="Review access change" onKeyDown={e => {
                  if (e.key === "Escape" && !write.current) {
                    e.preventDefault();
                    close(review.opener);
                  }
                }}>
                <strong>{row.name} · {decision(row.override)} → {decision(review.next)}</strong>
                <p>For chats in <b>{name}</b> that inherit project access, this connection will be{" "}
                  {state(review.next === null ? row.enabled : review.next === "on").toLowerCase()}.</p>
                <div className="sp-pr-actions">
                  <button type="button" disabled={saving} onClick={() => close(review.opener)}>Cancel</button>
                  <button type="button" disabled={saving} className="sp-pr-primary"
                    onClick={() => void apply(review)}>{saving ? "Applying…" : "Apply to project"}</button>
                </div>
              </div>}
            </li>)}
          </ul>}
        </>}
    </section>
    <ChatAccess projectId={projectId} threads={threads} revision={chatRevision}/>
  </div>;
}

function ChatAccess({ projectId, threads, revision }: { projectId: string; threads: Thread[]; revision: number }) {
  const [id, choose] = useState("");
  const choices = threads.filter(thread => thread.projectId === projectId && !thread.isHidden && !thread.isArchived && thread.archivedAt === null);
  const selected = choices.find(thread => thread.id === id);
  return <section className="sp-pr-block">
    <h3>Check a chat</h3>
    <p>See the chat’s current Gateway access and where it comes from. To inspect provider-specific servers, open Import in BB’s MCP manager.</p>
    {!!choices.length && <select aria-label="Chat connections" value={selected?.id ?? ""} onChange={e => choose(e.currentTarget.value)}>
      <ProjectChatOptions threads={choices}/>
    </select>}
    {!choices.length && <p>No chats available to check.</p>}
    {selected && <Effective key={JSON.stringify([selected.id, selected.host?.id, selected.providerId,
      selected.environment?.id, selected.environment?.path, selected.environment?.branchName, revision])}
      threadId={selected.id} projectId={projectId}/>}
  </section>;
}

function checkChat(projectId: string, threadId: string, signal: AbortSignal) {
  return readProjectSources({ action: "chat-mcp", projectId, threadId }, signal);
}

function Effective({ projectId, threadId }: { projectId: string; threadId: string }) {
  const [data, show] = useState<Awaited<ReturnType<typeof checkChat>> | null>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void checkChat(projectId, threadId, signal)
      .then(result => { if (!signal.aborted) show(result); })
      .catch(() => { if (!signal.aborted) show(null); });
    return () => controller.abort();
  }, [projectId, threadId]);

  if (data === undefined) return <p role="status">Checking chat access…</p>;
  if (!data?.available) return <p role="status">Chat Gateway access is unavailable. Check MCP connections in BB.</p>;
  return <>
    {data.partial && <p role="status">Only part of the connection list is available.</p>}
    {!data.partial && !data.rows.length && <p>No Gateway connections available for this chat.</p>}
    {!!data.rows.length && <ul className="sp-pr-apps">{data.rows.map(row => <li key={row.name}>
      <div className="sp-pr-connection">
        <div>
          <strong>{row.name}</strong>
          <small>{row.definition === "user" ? "User connection" : "Project-scoped Gateway connection"} · Default {state(row.enabled).toLowerCase()}</small>
          <small>{row.override === null ? "Inherited access" : "Chat override · " + state(row.override === "on")}</small>
        </div>
        <span data-on={row.on}>{state(row.on)} for chat</span>
      </div>
    </li>)}</ul>}
  </>;
}
