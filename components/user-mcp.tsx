import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBbNavigate, useRpc, useSdk } from "@get-bb/plugin-sdk/app";
import { Input } from "./ui/input";
import type { rpcContract } from "@/lib/rpc";
import type { UserInventory } from "@/lib/user-mcp";

const gatewayId = "bb--mcp-gateway";
const providers = {
  "claude-user": "Claude", "codex-config": "Codex", opencode: "OpenCode", gemini: "Gemini",
};
type Source = keyof typeof providers;
const sources = Object.keys(providers) as Source[];
type Machine = { id: string; name: string; kind: string | null; status: string };

export function ConnectionTabs({ labels, selected, choose, label }: {
  labels: string[]; selected: string; choose: (value: string) => void; label: string;
}) {
  return <div role="group" aria-label={label} className="sp-mcp-tabs">
    {labels.map((value, index) => <button key={value} type="button" aria-pressed={selected === value}
      onClick={() => choose(value)}
      onKeyDown={event => {
        const i = event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 :
          event.key === "Home" ? 0 : event.key === "End" ? labels.length - 1 : null;
        if (i == null) return;
        event.preventDefault();
        const next = (i + labels.length) % labels.length;
        (event.currentTarget.parentElement?.children[next] as HTMLButtonElement | undefined)?.focus();
        choose(labels[next]!);
      }}>{value}</button>)}
  </div>;
}

function Inventory({ data }: { data: UserInventory }) {
  const [tab, choose] = useState("All");
  const [query, search] = useState("");
  const labels = ["All", ...sources.filter(source => data.items.some(i => i.source === source)).map(s => providers[s])];
  const rows = new Map<string, UserInventory["items"]>();
  for (const item of data.items) {
    if (tab !== "All" && providers[item.source] !== tab) continue;
    if (!item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) continue;
    const group = rows.get(item.name) ?? [];
    group.push(item);
    rows.set(item.name, group);
  }
  return <>
    <ConnectionTabs label="Filter by provider" selected={tab} labels={labels} choose={choose}/>
    <Input type="search" aria-label="Search user servers" placeholder="Search user servers"
      value={query} onChange={event => search(event.currentTarget.value)} />
    {data.partial && <p role="status">Some configuration files or entries couldn’t be shown.</p>}
    <div className="sp-mcp-summary">
      <strong aria-live="polite">{rows.size} {rows.size === 1 ? "server name" : "server names"}</strong>
      <span>Configured on this machine</span>
    </div>
    {rows.size ? <ul className="sp-mcp-list">{[...rows].map(([name, items]) =>
      <li key={name}>
        <strong>{name}</strong>
        <div className="sp-mcp-sources">{items.map(item => {
          const kind = item.transport === "stdio" ? "Local" : item.imported ? "In BB" :
            item.importable ? "Import available" : item.transport.toUpperCase();
          return <span key={JSON.stringify(item)}>{providers[item.source]} · {kind}</span>;
        })}</div>
      </li>)}</ul> : <p>{query ? "No matching user servers." : "No user servers found."}</p>}
    <p>Local servers run through the provider. BB can import remote HTTP servers. A saved entry alone doesn’t confirm access in a running chat.</p>
  </>;
}

function HostInventory() {
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const api = useRef({ sdk, rpc });
  api.current = { sdk, rpc };
  const [hosts, setHosts] = useState<Machine[]>([]);
  const [machine, select] = useState("");
  const [data, set] = useState<UserInventory | null>(null);
  const [attempt, refresh] = useState(0);
  const [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    set(null);
    fail("");
    void (async () => {
      let selected = "";
      try {
        const list = (await api.current.sdk.hosts.list()).filter(h => h.type === "persistent" && h.status === "connected");
        if (!live) return;
        setHosts(list);
        if (!list.length) { fail("No connected machines."); return; }
        selected = machine || list.find(h => h.kind === "server")?.id || list[0]!.id;
        if (!list.some(h => h.id === selected)) {
          fail("This machine disconnected. Choose a connected machine.");
          return;
        }
        const result = await api.current.rpc.call("user_mcp_servers", { hostId: selected });
        if (!live) return;
        if (result?.hostId !== selected) throw Error();
        set(result);
      } catch {
        if (live) fail("Couldn’t check user servers. Check the machine and MCP Connections.");
      }
    })();
    return () => { live = false; };
  }, [machine, attempt]);
  return <div className="sp-mcp-panel">
    <div className="sp-mcp-summary">
      <select aria-label="Machine for user servers" value={machine || data?.hostId || hosts.find(h => h.kind === "server")?.id || ""}
        onChange={e => { set(null); select(e.currentTarget.value); }}>
        {machine && !hosts.some(h => h.id === machine) && <option value={machine} disabled>Disconnected</option>}
        {hosts.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
      </select>
      <button type="button" className="sp-text-action" onClick={() => refresh(n => n + 1)}>Refresh</button>
    </div>
    {error ? <p role="status">{error}</p> : data && (!machine || data.hostId === machine)
      ? <Inventory key={data.hostId} data={data}/> : <p role="status">Checking user configuration…</p>}
  </div>;
}

export function UserServers({ embedded = false }: { embedded?: boolean }) {
  const nav = useBbNavigate();
  const [open, toggle] = useState(embedded);
  const id = useId();
  return <section className="sp-user-servers" aria-label="User MCP servers">
    <div className="sp-mcp-summary">
      <button type="button" className="sp-mcp-toggle" onClick={() => toggle(v => !v)} aria-expanded={open} aria-controls={id}>
        <span aria-hidden="true">{open ? "▾" : "▸"}</span> User servers
      </button>
      {!embedded && <button type="button" className="sp-text-action"
        onClick={() => nav.experimental_toPluginManagement(gatewayId)}>MCP connections</button>}
    </div>
    <div id={id}>{open && <HostInventory/>}</div>
  </section>;
}

// Settings sections are plugin-owned in BB 0.52. Only contribute adjacent
// content when the stock Gateway's own settings section is unambiguous.
// The regular Superpowers settings section works without this host marker.
const container = '[data-testid="plugin-settings-sections"]';
const marker = '[data-bb-plugin="bb--mcp-gateway"]';
export function gatewaySettingsTarget(root: Document): HTMLElement | null {
  const matches = [...root.querySelectorAll<HTMLElement>(container)].filter(n => n.querySelector(marker));
  return matches.length === 1 ? matches[0]! : null;
}
export function GatewayUserServers() {
  const [target, set] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    let found: HTMLElement | null = null;
    const inspect = () => {
      const next = gatewaySettingsTarget(document);
      if (next !== found) { found = next; set(next); }
    };
    inspect();
    const hint = container + "," + marker;
    const related = (node: Node) => node instanceof Element && (node.matches(hint) || node.querySelector(hint));
    const observer = new MutationObserver(changes => {
      if ((found && !found.isConnected) || changes.some(c =>
        [...c.addedNodes].some(related) || [...c.removedNodes].some(related))) inspect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return target && createPortal(<div data-bb-plugin="superpowers" data-bb-plugin-scope-superpowers="" data-bb-plugin-root="">
    <UserServers embedded />
  </div>, target);
}
