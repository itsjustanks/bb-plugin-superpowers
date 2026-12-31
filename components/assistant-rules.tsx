import { useEffect, useMemo, useRef, useState } from "react";
import { useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "@/lib/rpc";
import type { AppList, Snapshot } from "@/lib/assistant-contract";
import {
  APP_MODES, EXTRA_LIMIT, MAX_APPS, MAX_LINKS, NOTES_LIMIT, PURPOSE_LIMIT, ROLES,
  instructions, roles, routeKey, sourceTitles,
  type AppRule, type AssistantRules, type Role, type Route,
} from "@/lib/assistant-rules";
import { providerLabel } from "@/lib/provider-sessions";
import type { Lane } from "@/lib/status";
import { ConnectionTabs } from "./user-mcp";
import { Icon } from "./ui/icon";
import { Input } from "./ui/input";
import { GenUiCompanion } from "./gen-ui-companion";

type Controls = { rules: AssistantRules; change: (patch: Partial<AssistantRules>) => void };
export type ChatOption = {
  id: string; title: string; project: string; provider: string; pinned: boolean; orchestrator?: boolean; role?: Role; lane: Lane | null;
};
const laneTitle = { attention: "Needs you", working: "Working", done: "Finished" };
const describe = (chat: ChatOption) =>
  [chat.lane && laneTitle[chat.lane], chat.role && roles[chat.role].title, chat.orchestrator && "Project orchestrator", chat.project, chat.provider].filter(Boolean).join(" · ");

const behaviors = [
  ["checkThreads", "Check related BB chats", "Check status and ownership before starting duplicate work."],
  ["conserveSpace", "Use disk space carefully", "Reuse checkouts, keep artifacts small and ask before cleanup."],
  ["handoff", "Finish with a handoff", "Summarize the outcome, evidence and open decisions."],
] as const;

export function Rules({ rules, change, fresh, pinned }: Controls & { fresh: boolean; pinned?: boolean }) {
  const firstRole = useRef<HTMLButtonElement>(null);
  const preview = instructions({ ...rules, enabled: true });
  return <>
    {fresh && !rules.enabled && <div className="sp-quickstart">
      <button type="button" onClick={() => {
        change({ enabled:true, focusReplies:true, visualReplies:true, selfRecap:true });
        firstRole.current?.focus({ preventScroll:true });
      }}><Icon name="Sparkles" className="size-4" />Use focused setup</button>
      <small>Enable rules, short answers and visual cards. Check this chat’s saved recap when needed. Review before saving.</small>
    </div>}
    <fieldset><legend>Role</legend>
      <div className="sp-role-grid">
        {ROLES.map(key => <button type="button" key={key} aria-pressed={key === rules.role}
          ref={key === rules.role ? firstRole : undefined}
          onClick={() => change({ role: key, purpose: rules.purpose.trim() && rules.purpose !== roles[rules.role].purpose
            ? rules.purpose : roles[key].purpose })}>
          <Icon name={roles[key].icon} className="size-4 shrink-0" />{roles[key].title}
        </button>)}
      </div>
    </fieldset>
    <div>
      <div className="sp-field-heading">
        <label htmlFor="sp-assistant-purpose">Purpose</label>
        {rules.purpose !== roles[rules.role].purpose && <button type="button" className="sp-text-action"
          onClick={() => change({purpose: roles[rules.role].purpose})}>Use template</button>}
      </div>
      <textarea id="sp-assistant-purpose" rows={3} value={rules.purpose} placeholder={roles[rules.role].purpose}
        maxLength={PURPOSE_LIMIT} onChange={e => change({ purpose: e.currentTarget.value })} />
    </div>
    <div className="sp-rule-list">
      {behaviors.map(([key, label, hint]) => <label key={key}>
        <input type="checkbox" checked={rules[key]} onChange={e => change({ [key]: e.currentTarget.checked })} />
        <span>{label}<small>{hint}</small></span>
      </label>)}
    </div>
    {pinned && rules.checkThreads && <div>
      <div className="sp-app-row">
        <label htmlFor="sp-directory">Find BB threads</label>
        <select id="sp-directory" value={rules.directory}
          onChange={e => change({ directory:e.currentTarget.value as AssistantRules["directory"] })}>
          <option value="selected">Linked chats only</option>
          <option value="project">This project</option>
          <option value="all">All projects</option>
        </select>
      </div>
      <small>The directory shares project names, chat titles, status and the purposes you save in Context. Only linked chats share saved recaps. BB’s other tools keep their own permissions.</small>
    </div>}
    <fieldset className="sp-rule-list">
      <legend>Reply style</legend>
      <label>
        <input type="checkbox" checked={rules.focusReplies}
          onChange={e => change({ focusReplies: e.currentTarget.checked })} />
        <span>Focus mode<small>Lead with the answer, keep steps short and give one next action. Adapted from I Have ADHD.</small></span>
      </label>
      <label>
        <input type="checkbox" checked={rules.visualReplies}
          onChange={e => change({ visualReplies: e.currentTarget.checked })} />
        <span>Visual replies<small>Show a verified MCP app or a Gen UI card when helpful. Pinned bots can ask about scope, priority, audience or format in chat.</small></span>
      </label>
      {rules.visualReplies && <GenUiCompanion inline />}
    </fieldset>
    <label>Additional rules
      <textarea rows={2} value={rules.extra} maxLength={EXTRA_LIMIT} placeholder="For example, draft replies and wait for me to send."
        onChange={e => change({ extra: e.currentTarget.value })} />
    </label>
    <details className="sp-rule-preview">
      <summary>Preview instructions · {new TextEncoder().encode(preview).length.toLocaleString()} bytes</summary>
      <p>{preview}</p>
    </details>
  </>;
}

function Recap({ threadId, id, notes, apply, source }: {
  threadId: string; id: string; notes: string; apply: (text: string) => void; source?: string;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const [preview, set] = useState<Snapshot | null>(null);
  const [state, status] = useState<"idle" | "loading" | "error">("idle");
  const read = async () => {
    if (state === "loading") return;
    status("loading");
    try {
      const result = await rpc.call("assistant_recap", { threadId, sourceId: id });
      if (result.id !== id) throw Error();
      set(result);
      status("idle");
    } catch { status("error"); }
  };
  const summary = preview?.summary;
  const additions = [notes.trim(),summary].filter(Boolean).join("\n");
  const label = source ? "Preview linked recap" : "Preview this chat’s recap";
  const subject = source ?? "this chat";
  return <div className="sp-read-recap">
    {preview ? <>
      {summary ? <>
        <small>Saved {preview.generatedAt && new Date(preview.generatedAt).toLocaleDateString()} · Review before adding</small>
        <p>{summary}</p>
        {additions.length > NOTES_LIMIT ? <small>Shorten your briefing to fit this recap.</small> :
          <button type="button" className="sp-text-action" disabled={notes.includes(summary)}
            aria-label={(notes.includes(summary) ? "In briefing" : "Add to briefing") + " · " + subject}
            onClick={() => apply(additions)}>
            {notes.includes(summary) ? "In briefing" : "Add to briefing"}
          </button>}
      </> : <small>No saved recap available. You can write a short brief above.</small>}
      <button type="button" className="sp-text-action" aria-label={"Hide recap · " + subject}
        onClick={() => set(null)}>Hide</button>
    </> : <button type="button" className="sp-text-action" disabled={state === "loading"} onClick={() => void read()}
      aria-label={state !== "idle" || !source ? undefined : label + " · " + source}>
      {state === "loading" ? "Checking…" : state === "error" ? "Unavailable · Try again" : label}
    </button>}
  </div>;
}

export function Briefing({ rules, change, choices, threadId }: Controls & { choices: ChatOption[]; threadId: string }) {
  const [search, set] = useState("");
  const [limit, more] = useState(5);
  const [leadsOnly, filterLeads] = useState(false);
  const available = useMemo(() => {
    const q = search.trim().toLowerCase();
    return choices.filter(c => (!leadsOnly || c.orchestrator) && !rules.links.includes(c.id) &&
      [c.title, describe(c), c.id].some(text => text.toLowerCase().includes(q)));
  }, [search, rules.links, choices, leadsOnly]);
  const recap = (id: string, source?: string) => <Recap threadId={threadId} id={id} source={source}
    notes={rules.notes} apply={notes => change({notes})} />;
  return <>
    <div>
      <div className="sp-field-heading"><label htmlFor="sp-brief">Standing brief</label>
        <small>{rules.notes.length} / {NOTES_LIMIT}</small></div>
      <textarea id="sp-brief" rows={4} value={rules.notes} maxLength={NOTES_LIMIT}
        placeholder="Priorities, deadlines and the last decision. Leave out secrets."
        onChange={e => change({notes:e.currentTarget.value})} />
      <small>Included when the session starts. A copied recap stays here until you edit or remove it.</small>
      {recap(threadId)}
    </div>
    <div className="sp-rule-list">
      <label>
        <input type="checkbox" checked={rules.selfRecap}
          onChange={event => change({selfRecap:event.currentTarget.checked})}/>
        <span>Check this chat’s latest saved recap
          <small>Read it on demand when earlier decisions matter. Requires BB Recap and chat checks.</small>
        </span>
      </label>
      {!rules.checkThreads && <button type="button" className="sp-text-action"
        onClick={() => change({checkThreads:true})}>Enable chat checks for recaps and links</button>}
    </div>
    <div>
      <div className="sp-field-heading"><strong>Linked chats</strong><small>{rules.links.length} / {MAX_LINKS}</small></div>
      <small>The bot can check status and short saved recaps on demand. No automatic summaries or new turns.</small>
      {rules.links.map(id => {
        const chat = choices.find(c => c.id === id);
        return <div key={id} className="sp-linked-chat">
          <div className="sp-field-heading">
            <span className="min-w-0"><strong>{chat?.title ?? "Unavailable chat"}</strong>
              <small>{chat ? describe(chat) : id}</small></span>
            <button type="button" className="sp-text-action" aria-label={"Unlink " + (chat?.title ?? id)}
              onClick={() => change({links:rules.links.filter(key => key !== id)})}>Unlink</button>
          </div>
          {chat && recap(id, chat.title + " · " + describe(chat))}
        </div>;
      })}
    </div>
    {rules.links.length < MAX_LINKS && <div>
      {choices.some(c => c.orchestrator) && <label className="sp-team-filter">
        <input type="checkbox" checked={leadsOnly} onChange={e=>{filterLeads(e.currentTarget.checked);more(5);}}/>
        Project orchestrators only
      </label>}
      {leadsOnly && <small>Links stay with the selected chat if its project changes orchestrators.</small>}
      <Input type="search" aria-label="Find a chat to link" placeholder="Find a chat or project" value={search}
        onKeyDown={e => {if(e.key === "Enter") e.preventDefault();}}
        onChange={e => {set(e.currentTarget.value);more(5);}} />
      {available.slice(0,limit).map(c => <button type="button" key={c.id} className="sp-link-chat" title={c.id}
        aria-label={"Link " + c.title + " · " + describe(c)}
        onClick={() => change({links:[...rules.links,c.id]})}>
        <Icon name={c.role ? roles[c.role].icon : c.pinned ? "Pin" : "MessageSquare"} className="size-4 shrink-0" />
        <span className="min-w-0"><strong>{c.title}</strong><small>{describe(c)}</small></span>
        <Icon name="Plus" className="ml-auto size-4 shrink-0" />
      </button>)}
      {!available.length && <small>No matching chats.</small>}
      {limit < available.length && <button type="button" className="sp-text-action" onClick={() => more(n => n+10)}>More chats</button>}
    </div>}
  </>;
}

const appModeTitles = { prefer: "Prefer", ask: "Ask first", avoid: "Avoid" };
export function Apps({ rules, change, threadId, provider }: Controls & { threadId: string; provider: string }) {
  const nav = useBbNavigate();
  const [tab, choose] = useState("All");
  const api = useRpc<typeof rpcContract>();
  const rpc = useRef(api);
  rpc.current = api;
  const [data, set] = useState<AppList | null>(null);
  const [failed, fail] = useState(false);
  const [attempt, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    set(null);
    fail(false);
    void rpc.current.call("assistant_apps", { threadId }).then(value => {
      if (value?.threadId !== threadId || !Array.isArray(value.apps)) throw Error();
      if (live) set(value);
    }).catch(() => { if (live) fail(true); });
    return () => { live = false; };
  }, [attempt, threadId]);

  const project = (a: Route) => a.source === "claude-project" || a.source === "mcp-json";
  const configured = data?.apps.filter(a => a.source !== "gateway" && (tab === "All" ||
    (tab === "Project" ? project(a) : !project(a)))) ?? [];
  const unavailable = rules.apps.filter(old => !data?.apps.some(app => routeKey(old) === routeKey(app)));
  function item(app: Route, label: string, disabled: boolean) {
    const key = routeKey(app);
    const mode = rules.apps.find(r => routeKey(r) === key)?.mode;
    const name = app.name;
    return <div className="sp-app-row" key={key}>
      <div className="min-w-0">
        <strong>{name}</strong><small>{sourceTitles[app.source]} · {label}</small>
      </div>
      <select aria-label={name + " · " + sourceTitles[app.source]} value={mode ?? ""}
        disabled={!mode && (disabled || rules.apps.length >= MAX_APPS)}
        onChange={event => {
          const other = rules.apps.filter(item => routeKey(item) !== key);
          const value = event.currentTarget.value as AppRule["mode"] | "";
          change({ apps: value ? [...other,{name,source:app.source,mode:value}] : other });
        }}>
        <option value="">Default</option>
        {APP_MODES.map(option => <option key={option} value={option} disabled={disabled}>{appModeTitles[option]}</option>)}
      </select>
    </div>;
  }
  return <>
    <div>
      <div className="sp-field-heading"><strong>Connected apps</strong>
        <button type="button" className="sp-text-action" disabled={!data && !failed} onClick={() => refresh(n => n+1)}>Refresh</button></div>
      <small>Preferences guide this bot. They cannot grant or block access. Manage permissions in BB or your provider.</small>
    </div>
    {!data && <small role="status">{failed ? "Couldn’t check apps. Saved preferences are still available." : "Checking connections…"}</small>}
    {data && <>
      <ConnectionTabs label="Connection scope" labels={["All", "BB", "User", "Project"]} selected={tab} choose={choose} />
      {(tab === "All" || tab === "BB") && <section><strong>BB Gateway</strong>
        {!data.gateway ? <small>Gateway unavailable for this chat.</small> :
          !data.apps.some(a=>a.source==="gateway") && <small>No Gateway connections in this chat.</small>}
        {data.apps.filter(a=>a.source==="gateway").map(a=>item(a, a.on ? "On for this chat" : "Off", a.on === false))}
        <button type="button" className="sp-text-action" onClick={() => nav.experimental_toPluginManagement("bb--mcp-gateway")}>Manage MCP connections</button>
      </section>}
      {tab !== "BB" && <section><strong>{providerLabel(provider)} configuration</strong>
        <small>{data.provider === "unavailable" ? "Provider configuration unavailable." :
          data.provider === "unsupported" ? "BB does not expose configuration for this provider." :
          "Configured servers may require sign-in. Availability can vary by session."}</small>
        {configured.map(a=>item(a,"Configured",false))}
        {data.provider === "ok" && !configured.length && <small>{tab === "Project" ?
          "No project entries reported by BB for this provider." : "No configured servers found."}</small>}
      </section>}
      {(data.truncated || data.provider === "partial") && <small>Some entries could not be shown.</small>}
    </>}
    {(data || failed) && !!unavailable.length && <section><strong>Saved preferences</strong>
      {unavailable.map(a=>item(a,"Unavailable",true))}
    </section>}
    {rules.apps.length >= MAX_APPS && <small>Set a preference back to Default to free a slot.</small>}
  </>;
}
