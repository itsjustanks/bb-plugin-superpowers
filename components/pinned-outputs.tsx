import { useEffect, useMemo, useRef, useState } from "react";
import {
  experimental_InfoSection as InfoSection, experimental_useConversationOutline as useOutline,
  useBbNavigate, useSdk, type ExperimentalThreadContextCardProps, type PluginMessageActionRegistration,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { changeOutput, observeOutputs, outputNotice, outputTitle, readOutputs, type OutputPin } from "@/lib/output-pins";
import { Icon } from "./ui/icon";
import { Input } from "./ui/input";

export const pinOutput: PluginMessageActionRegistration = {
  id: "pin-output",
  title: "Pin output",
  icon: "Pin",
  experimental_surfaces: ["thread-view"],
  experimental_placement: "menu",
  experimental_item({ sdk, message }) {
    const { experimental_messageSeq: seq, role, threadId } = message;
    if (!message.experimental_settled || !Number.isSafeInteger(seq) || seq < 1 ||
        !threadId || (role !== "user" && role !== "assistant")) return null;
    return {
      label: "Pin output",
      async run() {
        const result = await changeOutput(sdk.threads, threadId, { kind: "pin", target: { kind: "message", seq, role } });
        if (result === "pinned" || result === "already") toast.success(outputNotice[result]);
        else toast.error(outputNotice[result]);
      },
    };
  },
};

type Scope = { threadId: string; environmentId: string | null; leave?: () => void };
export function OutputSection({ threadId, environment }: ExperimentalThreadContextCardProps) {
  return <PinnedOutputs key={threadId} threadId={threadId} environmentId={environment?.id ?? null} card />;
}

// BB owns the metadata. Only the open Chat tools view and the floating card
// read it. Refresh after a local edit or when coming back from another device.
export function PinnedOutputs({ card, ...scope }: Scope & { card?: boolean }) {
  const { threadId } = scope;
  const sdk = useSdk();
  const client = useRef(sdk);
  client.current = sdk;
  const [state, setState] = useState<{ id: string; pins: OutputPin[] | null }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let request: AbortController | undefined;
    function load() {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      void (async () => {
        try {
          const data = await client.current.threads.getPluginMetadata({ threadId, signal });
          if (!signal.aborted) setState({ id: threadId, pins: readOutputs(data) });
        } catch {
          if (!signal.aborted) setState({ id: threadId, pins: null });
        }
      })();
    }
    const unwatch = observeOutputs(id => { if (threadId === id) load(); });
    const visible = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", visible);
    load();
    return () => {
      request?.abort();
      document.removeEventListener("visibilitychange", visible);
      unwatch();
    };
  }, [threadId, attempt]);
  const pins = state?.id === threadId ? state.pins : undefined;
  if (card && !pins?.length) return null;
  if (!pins) return pins === null ?
    <button type="button" className="sp-action-row" onClick={() => retry(n => n + 1)}>Pins unavailable · Try again</button> :
    <p role="status">Checking pinned outputs…</p>;
  if (!pins.length) return <p>Choose Pin output on a message’s menu or pin a file from Chat tools → Files.</p>;
  const items = <Outputs key={threadId} {...scope} pins={pins} compact={!!card} />;
  return card ? <InfoSection label="Pinned outputs">{items}</InfoSection> : items;
}

function Outputs({ threadId, environmentId, leave, pins, compact }: Scope & { pins: OutputPin[]; compact: boolean }) {
  const navigate = useBbNavigate();
  const { threads } = useSdk();
  const [more, show] = useState(false);
  const [editing, edit] = useState<OutputPin>();
  const [label, setLabel] = useState("");
  const [notice, notify] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const rows = useMemo(() => compact && !more ? pins.slice(0, 3) : pins, [compact, more, pins]);
  const needed = (role: "user" | "assistant") => rows.some(({ target, label }) =>
    !label && target.kind === "message" && target.role === role);
  const prompts = useOutline(threadId, "user", { enabled: needed("user") });
  const replies = useOutline(threadId, "assistant", { enabled: needed("assistant") });
  const titles = useMemo(() => {
    const labels = new Map<string, string>();
    for (const role of ["assistant", "user"] as const) {
      const keys = new Map<number, string>();
      for (const { target, label, key } of rows) {
        if (!label && target.kind === "message" && target.role === role) keys.set(target.seq, key);
      }
      if (!keys.size) continue;
      for (const item of (role === "assistant" ? replies : prompts).items) {
        const key = keys.get(item.messageSeq);
        if (key && item.preview) labels.set(key, outputTitle(item.preview));
        if (key) keys.delete(item.messageSeq);
        if (!keys.size) break;
      }
    }
    return labels;
  }, [rows, prompts.items, replies.items]);

  function open(pin: OutputPin) {
    const target = pin.target;
    notify("");
    try {
      if (target.kind === "message") {
        navigate.toThread(threadId, { messageSeq: target.seq });
      } else {
        if (target.kind === "workspace" && target.environmentId !== environmentId) {
          notify("This file belongs to a different checkout.");
          return;
        }
        const file = target.kind === "workspace" ? target : { ...target, threadId };
        if (!navigate.experimental_openFilePreview({ target: file, location: null })) {
          notify("BB couldn’t open this file."); return;
        }
      }
      leave?.();
    } catch { notify("Couldn’t open this output."); }
  }

  async function change(pin: OutputPin, rename: boolean) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    const result = await changeOutput(threads, threadId, rename ? { kind: "rename", pin, label } : { kind: "unpin", pin });
    if (result !== "unavailable") edit(undefined);
    notify(result === "renamed" || result === "removed" ? "" : outputNotice[result]);
    lock.current = false;
    setBusy(false);
  }

  return <div className="sp-outputs" data-compact={compact}>
    {rows.map(pin => {
      const { target } = pin;
      const message = target.kind === "message";
      const source = message ? (target.role === "assistant" ? "Reply" : "Message") + " #" + target.seq :
        target.kind === "workspace" ? "Workspace" : "This chat";
      const title = pin.label || (message ? titles.get(pin.key) || source : target.path.split("/").pop()!);
      if (editing?.key === pin.key) return <div key={pin.key} className="sp-output-edit"
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); edit(undefined); }
          if (e.key === "Enter") { e.preventDefault(); void change(editing, true); }
        }}>
        <Input autoFocus aria-label="Output label" placeholder="Use original name" maxLength={96}
          value={label} disabled={busy} onChange={e => setLabel(e.target.value)} />
        <button type="button" disabled={busy} onClick={() => edit(undefined)}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => void change(editing, true)}>Save</button>
      </div>;
      return <div key={pin.key} className="sp-output">
        <button type="button" className="sp-output-open" onClick={() => open(pin)}
          title={message ? title : target.path}>
          <Icon name={message ? "MessageSquare" : "File"} className="size-3.5" />
          <span>{title}{!compact && title !== source && <small>{message ? source : source + " · " + target.path}</small>}</span>
        </button>
        <button type="button" disabled={busy} title="Rename" aria-label={"Rename " + title}
          onClick={() => { setLabel(pin.label ?? ""); edit(pin); notify(""); }}>
          <Icon name="Edit" className="size-3.5" />
        </button>
        <button type="button" disabled={busy} title="Unpin" aria-label={"Unpin " + title}
          onClick={() => void change(pin, false)}><Icon name="X" className="size-3.5" /></button>
      </div>;
    })}
    {compact && pins.length > 3 && <button type="button" onClick={() => show(!more)}>
      {more ? "Show less" : "Show " + (pins.length - 3) + " more"}
    </button>}
    {notice && <p role="status">{notice}</p>}
  </div>;
}
