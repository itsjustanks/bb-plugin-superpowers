import { useEffect, useState, type ReactNode } from "react";
import { useBbNavigate, useSettings } from "@get-bb/plugin-sdk/app";
import { readProjectSources } from "@/lib/project-sources";
import { Icon } from "./ui/icon";
import "./project-sources.css";

type Props = { projectId: string; threadId?: string; navigationDisabled?: boolean };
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

export function ProjectSources({ projectId, threadId, navigationDisabled }: Props) {
  const [expanded, expand] = useState(false);
  return <details className="sp-context-sources" onToggle={e => expand(e.currentTarget.open)}>
    <summary><Icon name="Layers"/><span>Context sources</span><Icon name="ChevronDown"/></summary>
    {expanded && <SourceDetails key={JSON.stringify([projectId, threadId])} projectId={projectId} threadId={threadId}
      navigationDisabled={navigationDisabled}/>}
  </details>;
}

function SourceDetails({ projectId, threadId, navigationDisabled }: Props) {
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
    if (navigationDisabled) return text;
    return <button type="button" className="sp-source-link" onClick={() => nav.experimental_toPluginManagement(id)}>
      {text}<Icon name="ArrowUpRight"/>
    </button>;
  }
  const guide = pluginState[data?.guide ?? "unknown"];
  const memory = pluginState[data?.memory ?? "unknown"];
  const custom = data?.customInstructions;
  const configState = data?.chat === "child-or-fork" ? "Top-level only" : undefined;

  return <div className="sp-source-body">
    <p>These settings can affect new sessions. This view can’t verify what an agent loaded or which instruction files exist.</p>
    {data === undefined && <p role="status">Checking BB settings…</p>}
    {data === null && <p role="status">BB couldn’t confirm this scope. Live statuses are unknown.</p>}
    <section aria-label="Server and user context">
      <h4>Server and user</h4>
      <ul>
        <Source name={plugin("bb-guide", "BB Guide introduction")} state={guide}>
          BB can add its introduction when a provider session starts.
        </Source>
        <Source name={plugin("custom-instructions", "BB Custom instructions")} state={custom === "active" ? "Plugin active" : pluginState[custom ?? "unknown"]}>
          Server-wide instructions, if configured. The status only checks the plugin.
        </Source>
        <Source name="BB data-folder AGENTS.md" state="Inherited if present">
          BB can include these user instructions across projects. This file is separate from the checkout’s AGENTS.md.
        </Source>
        <Source name={plugin("memory", "BB Memory index")} state={memory}>
          When enabled, BB Memory can offer global and project summaries. Agents may request more detail.
        </Source>
        <Source name={navigationDisabled ? "Superpowers defaults" : <a className="sp-source-link" href={nav.experimental_settingsHref()}>Superpowers defaults<Icon name="ArrowUpRight"/></a>}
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
        <Source name="Checkout instructions" state="Unverified">
          Open .bb/AGENTS.md in Project guides to see BB’s workspace instructions. The root AGENTS.md is separate.
        </Source>
        {data?.claudeGuide !== undefined && <Source name="Claude guide reminder" state={data.claudeGuide?"On for new sessions":"Off"}>
          Superpowers can ask Claude to follow AGENTS.md alongside CLAUDE.md. BB can’t confirm which files Claude loaded.
        </Source>}
        {data?.orchestrator && <Source name="Orchestrator guidance" state="Offered to this chat">
          New sessions get a short guide to project skills, related threads, tasks and agent loops. Verify results and send gaps back to the same worker. Running sessions can retain earlier instructions.
        </Source>}
        <Source name="Working agreements" state={data?.offersAgreements==null ? "Unknown" :
          data.offersAgreements ? "Offered to agents" : "Not offered"}>
          In Memory, choose which agreements to share with new sessions in this project, including pinned bots.
          Folder briefs have their own sharing setting.
        </Source>
        <Source name="Skills and project references" state="On demand">
          Skill access depends on the checkout and provider. In Knowledge, choose which text to share with a chat.
        </Source>
      </ul>
    </section>
    <section aria-label="Chat context">
      <h4>Chat</h4>
      <ul>
        <Source name="Chat preferences and bot rules" state="Opt-in">
          Preferences belong to one chat. For a pinned bot, enable Use bot rules in Bot settings → Rules for the next eligible session.
          {data?.chat === "child-or-fork" ? " Bot rules skip child chats and forks." :
            threadId ? " This view doesn’t check the chat’s opt-ins." : ""}
        </Source>
        <Source name="Conversation and provider context" state="Unknown">
          The provider assembles the live context for each turn.
        </Source>
      </ul>
    </section>
  </div>;
}
