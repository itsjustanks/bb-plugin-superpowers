import { useEffect, useRef, useState } from "react";
import { useComposer } from "@get-bb/plugin-sdk/app";
import { appBridge, type Proposal, type Presentation } from "@/lib/mcp-apps/bridge";
import { denyFeatures, relay } from "@/lib/mcp-apps/sandbox";
import { accessChangedAfterCall, bounded, object, type Data } from "@/lib/mcp-apps/content";
import { appendToDraft } from "@/lib/composer-action";

type Request = { item: Proposal; respond: (result?: Data) => void };
type Props = {
  snapshot: Presentation;
  threadId: string;
  projectId: string | null;
  host?: string;
  run?: (tool: string, args: Data) => Promise<Data>;
  close: () => void;
};
const inspect = (v: unknown) =>
  JSON.stringify(v, null, 2).replace(
    /[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")
  );

function ReviewMessage({
  text,
  threadId,
  projectId,
  finish,
  pending,
}: Pick<Props, "threadId" | "projectId"> & {
  text: string;
  finish: (result?: Data) => void;
  pending: () => boolean;
}) {
  const composer = useComposer();
  const [origin] = useState(() =>
    composer.scope.kind === "thread" &&
    composer.scope.threadId === threadId &&
    composer.scope.projectId === projectId
      ? { ...composer.scope, key: composer.key }
      : null
  );
  const [error, setError] = useState(false);
  return (
    <>
      <pre>{text}</pre>
      {origin && (
        <button
          type="button"
          onClick={() => {
            if (!pending()) return;
            try {
              if (appendToDraft(composer, origin, text)) {
                finish({});
                return;
              }
            } catch {
              /* closed pane */
            }
            setError(true);
          }}
        >
          Add to draft
        </button>
      )}
      {(!origin || error) && <p>Open the original chat to add this message.</p>}
    </>
  );
}

export function McpAppView({ snapshot, threadId, projectId, host, run, close }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const approval = useRef<HTMLDivElement>(null);
  const bridge = useRef<ReturnType<typeof appBridge> | null>(null);
  const busy = useRef(false);
  const [height, resize] = useState(290);
  const [status, setStatus] = useState<"opening" | "loaded" | "ready" | "blocked">("opening");
  const [prompt, setPrompt] = useState<Request | null>(null);
  const [waiting, wait] = useState(false);
  const [notice, warn] = useState("");
  const [ended, end] = useState(false);
  const [edit, show] = useState(false);
  const [input, setInput] = useState(() => inspect(snapshot.input ?? {}));
  const primary = snapshot.primary;
  const canRun = !ended && run && primary && snapshot.callable?.some((t) => t.name === primary.name);
  const held = useRef<Request | null>(null);
  const uncertain = useRef(false);
  const ask = (item: Proposal, respond: Request["respond"]) => {
    if (held.current || busy.current || (item.kind === "tool" && uncertain.current)) {
      respond();
      return;
    }
    held.current = { item, respond };
    setPrompt(held.current);
  };

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const theme = () =>
      document.documentElement.classList.contains("dark") ||
      getComputedStyle(element).colorScheme === "dark" ||
      (getComputedStyle(element).colorScheme === "normal" && dark.matches)
        ? "dark"
        : "light";
    const context = () => ({
      theme: theme(),
      locale: navigator.language,
      containerDimensions: { width: Math.round(element.getBoundingClientRect().width), maxHeight: 720 },
    });
    function send(message: Data) {
      element?.contentWindow?.postMessage(message, "*");
    }
    const instance = appBridge({
      snapshot,
      context,
      resize,
      post: (data) => send({ type: "host", data }),
      review: ask,
      ready: () => setStatus("ready"),
    });
    bridge.current = instance;
    let started = false;
    let loaded = false;
    const block = () => {
      instance.dispose();
      bridge.current = null;
      held.current = null;
      setPrompt(null);
      setStatus("blocked");
    };
    const onMessage = (e: MessageEvent) => {
      if (
        !element.isConnected ||
        !element.contentWindow ||
        e.source !== element.contentWindow ||
        e.origin !== "null" ||
        !object(e.data)
      )
        return;
      if (e.data.type === "ready" && !started) {
        started = true;
        send({ type: "load", html: snapshot.html });
      } else if (started && e.data.type === "app") instance.receive(e.data.data);
      else if (started && e.data.type === "loaded") {
        loaded = true;
        setStatus((value) => (value === "opening" ? "loaded" : value));
      } else if (e.data.type === "blocked") block();
    };
    window.addEventListener("message", onMessage);
    const update = () => instance.update();
    const themeObserver = new MutationObserver(update);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme"],
    });
    const dimensions = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    dimensions?.observe(element);
    dark.addEventListener?.("change", update);
    const timeout = setTimeout(() => {
      if (!loaded) block();
    }, 9000);
    element.srcdoc = relay;
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
      dark.removeEventListener?.("change", update);
      themeObserver.disconnect();
      dimensions?.disconnect();
      instance.dispose();
      bridge.current = null;
      held.current = null;
    };
  }, [snapshot]);

  useEffect(() => {
    if (prompt) approval.current?.focus();
  }, [prompt]);
  function finish(result?: Data) {
    if (!prompt || prompt !== held.current) return;
    prompt.respond(result);
    held.current = null;
    setPrompt(null);
  }
  async function confirm() {
    if (prompt?.item.kind !== "tool" || !run || busy.current || held.current !== prompt) return;
    busy.current = true;
    wait(true);
    const active = bridge.current;
    try {
      const result = await run(prompt.item.name, prompt.item.args);
      if (active && active === bridge.current) {
        finish(result);
        warn(
          result.isError ? "The tool reported an error. Check the arguments." : "Result delivered to the app."
        );
      }
    } catch (error) {
      if (active && active === bridge.current) {
        uncertain.current = true;
        end(true);
        finish();
        warn(error instanceof Error && error.message === accessChangedAfterCall
          ? accessChangedAfterCall : "No confirmed result. Check the original service before reopening this app.");
      }
    } finally {
      busy.current = false;
      wait(false);
    }
  }
  function reviewInput() {
    if (!primary || !bridge.current || busy.current || held.current) return;
    try {
      const args: unknown = JSON.parse(input);
      if (object(args) && bounded(args, 16384)) {
        warn("");
        ask({ kind: "tool", name: primary.name, args }, (result) => {
          if (result) {
            bridge.current?.deliver(args, result);
            show(false);
          }
        });
        return;
      }
    } catch {
      /* local feedback only */
    }
    warn("Enter a JSON object up to 16 KiB.");
  }
  const item = prompt?.item;
  return (
    <section className="sp-app-view" aria-label="MCP app">
      <div className="sp-app-heading">
        <span>
          <strong>{primary?.name ?? "Embedded app"}</strong>
          <small>
            {host ?? "Message preview"} · {snapshot.uri}
          </small>
        </span>
        <button type="button" onClick={close}>
          Close
        </button>
      </div>
      {status === "blocked" ? (
        <p role="alert">This view could not load in BB’s sandbox.</p>
      ) : (
        <iframe
          ref={frame}
          title="Interactive MCP app"
          sandbox="allow-scripts"
          allow={denyFeatures}
          referrerPolicy="no-referrer"
          style={{ height }}
          inert={!!prompt}
        />
      )}
      {status === "opening" && <p role="status">Opening app…</p>}
      {!item && !notice && status !== "blocked" && primary && !snapshot.result && (
        <p>
          {canRun
            ? "No result was attached. This view may need a reviewed tool call."
            : "View only. This tool runs through the agent. No result was attached to this message."}
        </p>
      )}
      {!item && !notice && status !== "blocked" && primary && snapshot.result && (
        <p>Showing data supplied in this message. No tool was rerun.</p>
      )}
      {item && (
        <div
          className="sp-app-review"
          ref={approval}
          tabIndex={-1}
          role="group"
          aria-label="Review app request"
        >
          <strong>
            {item.kind === "tool" ? "Review tool call" : item.kind === "link" ? "Review link" : "Review draft"}
          </strong>
          {item.kind === "tool" ? (
            <>
              <p>
                {host} · <b>{item.name}</b>
              </p>
              <pre>{inspect(item.args)}</pre>
              <p>This can change data or use account credit. The app receives the result.</p>
              <button type="button" onClick={confirm} disabled={waiting}>
                {waiting ? "Running…" : "Run once"}
              </button>
            </>
          ) : item.kind === "link" ? (
            <>
              <pre>{item.url}</pre>
              <a href={item.url} rel="noopener noreferrer" target="_blank" onClick={() => finish({})}>
                Open in browser
              </a>
            </>
          ) : (
            <ReviewMessage
              {...{ threadId, projectId, finish }}
              pending={() => !!prompt && prompt === held.current}
              text={item.text}
            />
          )}
          {!waiting && (
            <button type="button" onClick={() => finish()}>
              Decline
            </button>
          )}
        </div>
      )}
      {status !== "blocked" && !item && canRun && (
        <>
          <button type="button" aria-expanded={edit} onClick={() => show(!edit)}>
            {edit ? "Hide arguments" : "Run " + primary.name + "…"}
          </button>
          {edit && (
            <div className="sp-app-input">
              <details>
                <summary>Input schema</summary>
                <pre>{inspect(primary.schema)}</pre>
              </details>
              <label>
                Arguments as JSON
                <textarea
                  value={input}
                  spellCheck={false}
                  maxLength={16384}
                  onChange={(e) => setInput(e.currentTarget.value)}
                  rows={4}
                />
              </label>
              <button type="button" onClick={reviewInput}>
                Review call
              </button>
            </div>
          )}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
