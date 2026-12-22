import { useLayoutEffect, useRef, useState } from "react";
import { experimental_usePluginId } from "@get-bb/plugin-sdk/app";
import {
  loadShortcuts, maxShortcuts, nameLimit, promptLimit, saveShortcuts,
  shortcutKey, visualBriefs, type Shortcut,
} from "@/lib/visual-briefs";
import { Input } from "./ui/input";
import { Icon } from "./ui/icon";

const errors = {
  invalid: "Give each shortcut a different name and a request. Built-in names are reserved.",
  changed: "Shortcuts changed in another tab. Copy any unsaved text and reopen this section.",
  unavailable: "Couldn’t save in this browser. Check site storage and try again.",
};

function Editor() {
  const key = shortcutKey(experimental_usePluginId());
  const [saved, update] = useState(() => loadShortcuts(key));
  const [draft, edit] = useState<(Shortcut & { index: number }) | null>(null);
  const [error, report] = useState("");
  const [notice, announce] = useState("");
  const [removing, remove] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const returnTo = useRef<number | null>(null);
  const index = draft?.index;
  useLayoutEffect(() => {
    if (index !== undefined) nameInput.current?.focus();
    else if (returnTo.current !== null) {
      rows.current?.querySelectorAll("button")[returnTo.current]?.focus();
      returnTo.current = null;
    }
  }, [index]);
  if (!saved) return <p role="alert">Can’t read shortcuts in this browser. The built-in requests still work.</p>;
  function start(i: number) {
    returnTo.current = i;
    announce("");
    edit({ index: i, name: saved?.[i]?.name ?? "", prompt: saved?.[i]?.prompt ?? "" });
  }
  function close() {
    remove(false);
    report("");
    edit(null);
  }
  function save() {
    if (!saved || !draft) return;
    const next = saved.slice();
    if (removing) next.splice(draft.index, 1);
    else next[draft.index] = { name: draft.name, prompt: draft.prompt };
    const result = saveShortcuts(key, saved, next);
    if (typeof result === "string") return report(errors[result]);
    update(result);
    announce(removing ? "Shortcut removed." : "Shortcut saved on this device.");
    close();
  }
  return <>
    <div className="sp-shortcut-list" ref={rows} hidden={!!draft}>
      {saved.map((item, i) =>
        <button type="button" key={item.name} onClick={() => start(i)} aria-label={"Edit " + item.name}>
          <span>{item.name}</span><Icon name="Edit" className="size-4 shrink-0" />
        </button>)}
      {saved.length < maxShortcuts && <button type="button" onClick={() => start(saved.length)}>
        <Icon name="Plus" className="size-4" /> Add shortcut
      </button>}
    </div>
    {draft && <div className="sp-shortcut-editor" onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (removing) remove(false);
        else close();
      } else if (event.key === "Enter" && event.target === nameInput.current) {
        event.preventDefault();
      }
    }}>
      <label>Shortcut name
        <Input ref={nameInput} maxLength={nameLimit} placeholder="Weekly progress" value={draft.name}
          readOnly={removing} onChange={e => edit({ ...draft, name: e.currentTarget.value })} />
      </label>
      <label>Request
        <textarea rows={3} maxLength={promptLimit} value={draft.prompt} readOnly={removing}
          placeholder="Show completed work, blockers and next steps on a board."
          onChange={e => edit({ ...draft, prompt: e.currentTarget.value })} />
      </label>
      {error && <p role="alert">{error}</p>}
      {removing && <p role="status">Remove “{saved[draft.index]?.name}” from this device?</p>}
      <div className="sp-setup-actions">
        <button type="button" onClick={save} disabled={!removing && (!draft.name.trim() || !draft.prompt.trim())}>
          {removing ? "Confirm removal" : "Save shortcut"}
        </button>
        <button type="button" onClick={() => removing ? remove(false) : close()}>Cancel</button>
        {!removing && saved[draft.index] && <button type="button" onClick={() => { report(""); remove(true); }}>Remove</button>}
      </div>
    </div>}
    {notice && <p role="status">{notice}</p>}
  </>;
}

export function VisualShortcuts() {
  const [open, setOpen] = useState(false);
  return <details className="sp-setup-guide sp-visual-shortcuts" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Visual shortcuts</summary>
    <p>Choose + → Inline brief or search for GenUI in the command palette. Assign keys in BB’s keyboard settings.</p>
    <ul>{visualBriefs.map(b => <li key={b.id}>
      <Icon name={b.icon} className="size-4 shrink-0" /><span>{b.name}<small>{b.detail}</small></span>
    </li>)}</ul>
    <strong>My shortcuts</strong>
    <p>Save up to {maxShortcuts} requests in this browser. Everyone using this browser profile can see them.
      Leave out secrets. Choosing a shortcut adds a card request to your draft for review.</p>
    {open && <Editor />}
  </details>;
}
