import { useEffect, useState, type ReactNode } from "react";
import { useBbNavigate, useSettings } from "@get-bb/plugin-sdk/app";
import { readProjectSources } from "@/lib/project-sources";
import { Icon } from "./ui/icon";
import "./project-sources.css";

type Props = { projectId: string; threadId?: string };
type Summary = Awaited<ReturnType<typeof loadSummary>>;
const loadSummary = ({ projectId, threadId }: Props, signal: AbortSignal) =>
  readProjectSources({ action: "context", projectId, threadId: threadId ?? null }, signal);

function Source({ name, state, children }: { name: ReactNode; state: string; children: ReactNode }) {
  return <li>
    <div className="sp-source-label"><strong>{name}</strong><span>{state}</span></div>
    <p>{children}</p>
  </li>;
}

function setting(value: unknown, enabled: string) {
  return value === true ? enabled : value === false ? "Off" : "Unknown";
}

const pluginState = {
  active: "Active",
  off: "Off",
  unavailable: "Unavailable",
  unknown: "Unknown",
} as const;

export function ProjectSources({ projectId, threadId }: Props) {
  const [expanded, expand] = useState(false);
  return <details className="sp-context-sources" onToggle={e => expand(e.currentTarget.open)}>
    <summary><Icon name="Layers"/><span>Context sources</span><Icon name="ChevronDown"/></summary>
    {expanded && <SourceDetails key={JSON.stringify([projectId, threadId])} projectId={projectId} threadId={threadId}/>}
  </details>;
}

function SourceDetails({ projectId, threadId }: Props) {
  const nav = useBbNavigate();
  const { values } = useSettings();
  const [data, show] = useState<Summary | null>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void loadSummary({ projectId, threadId }, signal)
      .then(result => { if (!signal.aborted) show(result); })
      .catch(() => { if (!signal.aborted) show(null); });
    return () => controller.abort();
  }, [projectId, threadId]);

  function plugin(id: string, text: string) {
    return <button type="button" className="sp-source-link" onClick={() => nav.experimental_toPluginManagement(id)}>
      {text}<Icon name="ArrowUpRight"/>
    </button>;
  }
  const guide = pluginState[data?.guide ?? "unknown"];
  const memory = pluginState[data?.memory ?? "unknown"];
  const custom = data?.customInstructions;
  const configState = data?.chat === "child-or-fork" ? "Top-level only" : undefined;

  return <div className="sp-source-body">
    <p>Current settings and possible instruction sources. An open session may still use earlier settings. Its exact prompt is unknown here.</p>
    {data === undefined && <p role="status">Checking BB settings…</p>}
    {data === null && <p role="status">BB couldn’t confirm this scope. Live statuses are unknown.</p>}
    <section aria-label="Server and user context">
      <h4>Server and user</h4>
      <ul>
        <Source name={plugin("bb-guide", "BB Guide introduction")} state={guide}>
          BB can add its introduction when a provider session starts.
        </Source>
        <Source name={plugin("custom-instructions", "BB Custom instructions")} state={custom === "active" ? "Plugin active" : pluginState[custom ?? "unknown"]}>
          Saved text applies across this BB server. Whether text is configured is unknown here.
        </Source>
        <Source name="BB data-folder AGENTS.md" state="Inherited if present">
          BB adds the user instructions to new provider sessions across projects.
        </Source>
        <Source name={plugin("memory", "BB Memory index")} state={memory}>
          The active plugin can add a limited index of global and project summaries. Full records are available on demand.
        </Source>
        <Source name={<a className="sp-source-link" href={nav.experimental_settingsHref()}>Superpowers defaults<Icon name="ArrowUpRight"/></a>}
          state="New sessions">
          <span className="sp-source-preferences">
            <span>Progress guidance · {configState ?? setting(values?.suggestTaskPlans, "Opted in")}</span>
            <span>Interactive results · {configState ?? setting(values?.preferMcpViews, "Opted in")}</span>
            <span>Media Studio · {configState ?? setting(values?.mediaStudioSkill, "On demand")}</span>
          </span>
          Bot rules can change interactive results. Progress guidance applies to ordinary top-level chats.
        </Source>
      </ul>
    </section>
    <section aria-label="Project context">
      <h4>Project</h4>
      <ul>
        <Source name="Workspace rules" state="Unknown">
          BB adds the checkout’s .bb/AGENTS.md when present. The provider may also load its own rule files, such as a root AGENTS.md.
        </Source>
        <Source name="Working agreements and folder briefs" state="Opt-in">
          Superpowers offers only approved agreements and briefs to eligible chats. Sharing status is unknown here.
        </Source>
        <Source name="Skills and project references" state="On demand">
          Agents can open available skills. Project references can be added to a draft from Context.
        </Source>
      </ul>
    </section>
    <section aria-label="Chat context">
      <h4>Chat</h4>
      <ul>
        <Source name="Chat preferences and bot rules" state="Opt-in">
          Approved preferences apply only to their chat. Bot rules apply to eligible top-level chats.
          {threadId ? " The selected chat’s opt-ins are unknown here." : " Open Context from a chat to check its scope."}
        </Source>
        <Source name="Conversation and provider context" state="Unknown">
          The provider assembles the live context for each turn.
        </Source>
      </ul>
    </section>
  </div>;
}
