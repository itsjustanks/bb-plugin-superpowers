import { useEffect, useMemo, useRef, useState } from "react";
import { useComposer } from "@get-bb/plugin-sdk/app";
import type {
  ExperimentalCodeFenceRendererProps,
  PluginMessageDirectiveMessage,
  PluginMessageDirectiveProps,
} from "@get-bb/plugin-sdk/app";
import {
  appPath,
  object,
  parseBlock,
  slugPattern,
  toolPattern,
  type AppTarget,
  type Data,
  type Locator,
} from "@/lib/mcp-apps/content";
import type { Presentation } from "@/lib/mcp-apps/bridge";
import { appendToDraft, ownsDraft } from "@/lib/composer-action";
import { searchTool, type ToolMatch } from "@/lib/mcp-apps/composio";
import { ComposioFinder } from "./composio-finder";
import { McpAppView } from "./mcp-app-view";

type Scope = Pick<PluginMessageDirectiveMessage, "threadId" | "projectId">;
type Linked = AppTarget & {
  tool?: string;
  input?: Data;
  result?: Data;
  add?: (text: string) => void;
};
async function appPost(scope: AppTarget, operation: Data, signal?: AbortSignal) {
  const { connection, threadId, projectId } = scope;
  const response = await fetch("/api/v1/plugins/superpowers/http" + appPath, {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    credentials: "same-origin",
    signal,
    headers: { "Content-Type": "application/json", "X-Superpowers-Action": "mcp-app" },
    body: JSON.stringify({ connection, threadId, projectId, ...operation }),
  });
  const data: unknown = await response.json();
  if (!object(data)) throw new Error();
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "");
  return data;
}

// A directive can also be viewed in a preview or beside another thread.
// Bind only the matching draft and check its identity again on insertion.
function InlineFinder({ threadId, projectId, connection, search }: AppTarget & {
  search: (query: string) => Promise<ToolMatch[]>;
}) {
  const composer = useComposer();
  const [origin] = useState(() =>
    composer.scope.kind === "thread" && composer.scope.threadId === threadId && composer.scope.projectId === projectId
      ? { ...composer.scope, key: composer.key }
      : null
  );
  function add(text: string) {
    try {
      if (origin && appendToDraft(composer, origin, text)) return "Added to this chat’s draft.";
    } catch {
      // The editor can close between rendering the button and clicking it.
    }
    return "Couldn’t add to the original draft. You can still copy the name.";
  }
  return <ComposioFinder connection={connection} search={search}
    add={origin && ownsDraft(composer, origin) ? add : undefined} />;
}

// Unmounting, re-rendering a revised fence or changing chat closes the old
// lease. A token never enters a directive, iframe, local storage or draft.
function Connected(scope: Linked) {
  const lease = useRef<{ controller: AbortController; token?: string; sequence: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [apps, setApps] = useState<string[] | null>(null);
  const [host, setHost] = useState("");
  const [finder, setFinder] = useState(false);
  const [gateway, setGateway] = useState(false);
  const live = useRef(false);
  const [error, failed] = useState("");
  const [view, show] = useState<Presentation | null>(null);
  const [busy, wait] = useState(false);
  const pending = useRef(false);
  function release() {
    const active = lease.current;
    lease.current = null;
    active?.controller.abort();
    if (active?.token) void appPost(scope, { action: "close", token: active.token }).catch(() => {});
  }
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      release();
    };
  }, []);
  function close() {
    release();
    pending.current = false;
    show(null);
    setFinder(false);
    setApps(null);
    wait(false);
    failed("");
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  async function inspect(tool?: string) {
    if (pending.current) return;
    pending.current = true;
    wait(true);
    failed("");
    const current = lease.current ?? { controller: new AbortController(), sequence: 0, token: undefined };
    lease.current = current;
    const { signal } = current.controller;
    try {
      if (!tool) {
        const result = await appPost(scope, { action: "discover" }, signal);
        if (current !== lease.current) return;
        if (!Array.isArray(result.apps)) throw new Error();
        current.token = typeof result.token === "string" ? result.token : undefined;
        const choices = result.apps.filter(
          (n) => typeof n === "string" && toolPattern.test(n) && (!scope.tool || n === scope.tool)
        );
        const composio = result.composio === true && result.viaGateway === true &&
          (!scope.tool || scope.tool === searchTool) && !!current.token;
        setGateway(result.viaGateway === true);
        setFinder(composio);
        setApps(choices);
        if (typeof result.host === "string") setHost(result.host);
        if (!choices.length && !composio) release();
      } else if (current.token && apps?.includes(tool)) {
        const result = await appPost(scope, { action: "open", token: current.token, tool }, signal);
        if (current !== lease.current) return;
        if (
          typeof result.html !== "string" ||
          typeof result.uri !== "string" ||
          !Array.isArray(result.callable) ||
          !object(result.primary) ||
          result.primary.name !== tool
        )
          throw new Error();
        show({
          html: result.html,
          uri: result.uri,
          callable: result.callable,
          primary: result.primary as Presentation["primary"],
          input: scope.input,
          result: scope.result,
        });
      }
    } catch (e) {
      if (current === lease.current) {
        release();
        setApps(null);
        failed(
          e instanceof Error && e.message.startsWith("This ")
            ? e.message
            : "Couldn’t open this app. Check access or use an embedded view."
        );
      }
    } finally {
      if (live.current && (current === lease.current || (!lease.current && pending.current))) {
        pending.current = false;
        wait(false);
      }
    }
  }
  async function run(tool: string, args: Data) {
    const current = lease.current;
    if (!current?.token) throw new Error();
    const response = await appPost(
      scope,
      { action: "call", token: current.token, sequence: ++current.sequence, tool, args },
      current.controller.signal
    );
    if (current !== lease.current || !object(response.result)) throw new Error();
    return response.result;
  }
  async function search(query: string): Promise<ToolMatch[]> {
    const current = lease.current;
    if (pending.current || !current?.token || !finder) return [];
    pending.current = true;
    wait(true);
    try {
      const data = await appPost(
        scope,
        { action: "search", tool: searchTool, query, token: current.token, sequence: ++current.sequence },
        current.controller.signal
      );
      if (current !== lease.current) return [];
      if (!Array.isArray(data.matches)) throw new Error();
      return data.matches as ToolMatch[];
    } catch {
      if (current === lease.current) {
        release();
        setApps(null);
        setFinder(false);
        requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
        failed("Couldn’t confirm the search. Check this connection and reopen the finder.");
      }
      return [];
    } finally {
      if (live.current && (!lease.current || current === lease.current)) {
        pending.current = false;
        wait(false);
      }
    }
  }
  const source = gateway ? scope.connection + " · " + host + " via BB Gateway" : host;
  if (view) return <McpAppView {...scope} snapshot={view} host={source} run={run} close={close} />;
  return (
    <div className="sp-app-choice" data-launcher={!apps && !!scope.tool || undefined}>
      {scope.tool && !finder && (
        <strong>
          {scope.tool} · {scope.connection}
        </strong>
      )}
      {apps ? (
        <>
          {finder && (scope.tool === searchTool && !scope.add
            ? <InlineFinder {...scope} search={search} />
            : <ComposioFinder connection={scope.connection} search={search} add={scope.add} />)}
          {finder && scope.add && (
            <button type="button" disabled={busy}
              onClick={() => scope.add?.(appPrompt(scope.connection, searchTool))}>Ask for this finder in chat</button>
          )}
          {!apps.length ? !finder && (
            <p role="status">No compatible app advertised for this chat.</p>
          ) : (
            <>
              <p>
                Open a self-contained app from {source}. External assets are blocked. Tool calls require review.
              </p>
              {(scope.input || scope.result) && (
                <details className="sp-app-data">
                  <summary>Review data from this message</summary>
                  <pre>{JSON.stringify({ arguments: scope.input, toolResult: scope.result }, null, 2)}</pre>
                </details>
              )}
              {scope.result && (
                <p>Opening shares the supplied result with this sandbox, without rerunning the tool.</p>
              )}
              {apps.map((tool) => (
                <div className="sp-app-option" key={tool}>
                  <button type="button" disabled={busy} onClick={() => void inspect(tool)}>
                    Open {tool}
                    {scope.result ? " with result" : ""}
                  </button>
                  {scope.add && (
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={"Draft a request for " + tool}
                      onClick={() => scope.add?.(appPrompt(scope.connection, tool))}
                    >
                      Ask in chat
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
          <button type="button" onClick={close}>
            Close
          </button>
        </>
      ) : (
        <button ref={trigger} type="button" disabled={busy} onClick={() => void inspect()}>
          {busy ? "Checking apps…" : "Check for apps"}
          {!scope.tool && " · " + scope.connection}
        </button>
      )}
      {busy && apps && !finder && <p role="status">Reading the app view…</p>}
      {error && <p role="status">{error}</p>}
    </div>
  );
}

// App references are generated only from confirmed discovery results, never
// from a server's description or HTML. A draft cannot authorize a tool call.
function appPrompt(connection: string, tool: string) {
  return (
    "Show this interactive MCP app by returning the next line exactly on its own. " +
    "Don't run a tool or substitute an action.\n" +
    '::mcp-app{server="' +
    connection +
    '" tool="' +
    tool +
    '"}'
  );
}
export function LinkedApp(props: Linked) {
  const { threadId, projectId, connection, tool, input, result } = props;
  // Changing arguments within one message invalidates both the running page
  // and its pending review. Keep raw inputs out of React keys.
  const [draft, setDraft] = useState({ input, result, revision: 0 });
  if (draft.input !== input || draft.result !== result)
    setDraft({ input, result, revision: draft.revision + 1 });
  if (!slugPattern.test(connection) || (tool && !toolPattern.test(tool))) return null;
  return <Connected key={JSON.stringify([threadId, projectId, connection, tool, draft.revision])} {...props} />;
}

function EmbeddedView({ snapshot, message }: { snapshot: Presentation; message: Scope }) {
  const [open, expand] = useState<Presentation | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  if (open === snapshot)
    return (
      <McpAppView
        snapshot={snapshot}
        {...message}
        close={() => {
          expand(null);
          requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
        }}
      />
    );
  return (
    <div className="sp-app-choice">
      <strong>Embedded app · {snapshot.uri}</strong>
      <p>Runs only the content supplied in this message. External assets and connected tools are blocked.</p>
      <button ref={trigger} type="button" onClick={() => expand(snapshot)}>
        Open preview
      </button>
    </div>
  );
}
function target(message: PluginMessageDirectiveMessage, locator: Locator) {
  return message.projectId ? (
    <LinkedApp key={message.id} {...locator} threadId={message.threadId} projectId={message.projectId} />
  ) : null;
}
export function AppDirective({ attributes, message, source }: PluginMessageDirectiveProps) {
  const { server, tool } = attributes;
  if (
    !message.projectId ||
    !server ||
    !tool ||
    !slugPattern.test(server) ||
    !toolPattern.test(tool) ||
    Object.keys(attributes).some((k) => k !== "server" && k !== "tool")
  )
    return <code>{source}</code>;
  return target(message, { connection: server, tool });
}

export function AppFence({ status, Original, code, message, language }: ExperimentalCodeFenceRendererProps) {
  const [source, reveal] = useState(false);
  const parsed = useMemo(
    () => (status === "closed" && (language === "mcp-app" || language === "mcp-ui") ? parseBlock(code) : null),
    [code, status, language]
  );
  if (!parsed || ("connection" in parsed && !message.projectId)) return <Original />;
  return (
    <div className="sp-app-block">
      {"connection" in parsed ? (
        target(message, parsed)
      ) : (
        <EmbeddedView
          key={JSON.stringify([message.projectId, message.threadId, message.id])}
          message={message}
          snapshot={parsed}
        />
      )}
      <details onToggle={(e) => reveal(e.currentTarget.open)}>
        <summary>View source</summary>
        {source && <Original />}
      </details>
    </div>
  );
}
