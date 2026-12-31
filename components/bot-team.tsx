import { useEffect, useMemo, useState } from "react";
import { projectRuns, size, workSummary, type RunNode } from "@/lib/agent-runs";
import { AgentRun, WorkMix } from "./agent-run";
import { TEAM_LINKS, teamLinks } from "@/lib/assistant-contract";
import type { AssistantProfile } from "@/lib/assistant";
import { roles, type Role } from "@/lib/assistant-rules";
import { reasonFor } from "@/lib/chat-activity";
import { teamPins } from "@/lib/device-toggle";
import type { Chat } from "@/lib/model";
import type { Lead } from "@/lib/project-leads";
import { providerLabel } from "@/lib/provider-sessions";
import { useDeviceToggle } from "./device-settings";
import { Icon } from "./ui/icon";
import "./bot-team.css";

export type Bot = { chat: Chat; profile: AssistantProfile; shortcut: string };
type Team = {
  bots: Bot[];
  active: string | null;
  roster: ReadonlyMap<string, Role>;
  select: (bot: Bot) => void;
};
export type TeamChartProps = Team & {
  threads: readonly Chat["thread"][];
  leads: ReadonlyMap<string, Lead> | null;
  navigate: (id: string) => void;
  edit: (bot: Bot, inbox: boolean, startTab?: "Rules" | "Briefing") => void;
};
const nameOf = (bot: Bot) => bot.profile.name || bot.chat.thread.displayTitle;

export function botStatus(thread: Chat["thread"], showProvider = true) {
  const state = reasonFor(thread);
  return state === "reply" ? "Needs you" : state === "failed" ? "Check error" :
    state === "working" ? "Working" : state === "queued" ? "Queued" :
    showProvider ? providerLabel(thread.providerId) : null;
}

// Optional shortcuts don't register extra sidebar rows or keyboard targets.
export function TeamPins({ bots, active, roster, select }: Team) {
  const expanded = useDeviceToggle(teamPins);
  if (!expanded || !bots.length) return null;
  return <li className="sp-team-pins">
    <div role="group" aria-label="Pinned assistants">
      {bots.slice(0, 2).map(bot => {
        const { thread } = bot.chat;
        const role = roster.get(thread.id);
        const label = nameOf(bot);
        const title = role ? label + " · " + roles[role].title : label;
        return <button type="button" key={thread.id} aria-current={thread.id === active ? "page" : undefined}
          aria-label={"Open assistant " + title} title={title} onClick={() => select(bot)}>
          <span><Icon name={role && bot.profile.icon === "Bot" ? roles[role].icon : bot.profile.icon} /></span>
          <span>{label}</span><small>{botStatus(thread)}</small>
        </button>;
      })}
    </div>
  </li>;
}

// One bounded read on opening the chart. Changes to the active roster
// invalidate the snapshot, independently of chat activity or sidebar renders.
function useTeamLinks(roster: Team["roster"]) {
  const [snapshot,set]=useState<{roster:Team["roster"]; rows:Map<string,string[]> | null}>();
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    async function load() {
      try {
        const response=await fetch("/api/v1/plugins/superpowers/http"+TEAM_LINKS,
          {signal,cache:"no-store",credentials:"same-origin",redirect:"error"});
        if (!response.ok) throw Error();
        const links=teamLinks.parse(await response.json());
        if (!signal.aborted) set({roster,rows:new Map(links.map(row=>[row.threadId,row.links]))});
      } catch { if(!signal.aborted) set({roster,rows:null}); }
    }
    void load();
    return ()=>controller.abort();
  },[roster]);
  return snapshot?.roster===roster ? snapshot.rows : undefined;
}

function Crew({root,name,navigate}:{root:RunNode;name:string;navigate:TeamChartProps["navigate"]}) {
  const [expanded,set]=useState(false);
  const n=size(root.below);
  return <div className="sp-crew">
    <button type="button" aria-label={"Delegated work for "+name} aria-expanded={expanded} onClick={()=>set(!expanded)}>
      <Icon name={expanded?"ChevronDown":"ChevronRight"}/>
      <span>{n} {n===1?"subthread":"subthreads"}<small>{workSummary(root.below)}</small></span>
      <WorkMix work={root.below}/>
    </button>
    {expanded && <AgentRun root={root} hideRoot open={t=>navigate(t.id)}/>}
  </div>;
}

export function TeamChart({bots, roster, threads, leads, active, select, navigate, edit}: TeamChartProps) {
  const links=useTeamLinks(roster);
  const byProject=useMemo(()=>{
    const map=new Map<string,Chat["thread"][]>();
    for(const thread of threads) {
      const list=map.get(thread.projectId) ?? [];
      list.push(thread);
      map.set(thread.projectId,list);
    }
    return map;
  },[threads]);
  const visible=new Map(threads.filter(t=>!t.isHidden && !t.isArchived && t.archivedAt==null &&
    !t.lifecycleOwnerThreadId).map(t=>[t.id,t]));
  const teams=new Map<string,Bot[]>();
  for(const bot of bots) {
    const projectId=bot.chat.thread.projectId;
    const members=teams.get(projectId) ?? [];
    members.push(bot);
    teams.set(projectId,members);
  }
  return <section className="sp-team-chart" aria-label="Team org chart">
    <p>Grouped by home project. Expand subthreads to see delegated work. Briefing links are recap sources only.</p>
    {links===null && <small role="status">Recap links unavailable. Check each bot’s Briefing.</small>}
    {[...teams].map(([id,members])=>{
      const project=members[0]!.chat.project;
      const personal=project?.isPersonal || id==="proj_personal";
      const lead=!personal && project && leads?.get(id)?.thread;
      const crew=projectRuns(id,byProject.get(id) ?? []).nodes;
      const pinnedLead=lead && members.find(bot=>bot.chat.thread.id===lead.id);
      const title=personal?"Independent · Personal":project?.name || "Project unavailable";
      return <section key={id} aria-label={title} className="sp-team-group">
        <h3><Icon name={personal?"Bot":"Folder"}/>{title}</h3>
        {lead && !pinnedLead && <button type="button" className="sp-team-lead" onClick={()=>navigate(lead.id)}>
          <span>Orchestrator</span><bdi>{lead.displayTitle}</bdi><Icon name="ArrowUpRight"/>
        </button>}
        {!personal && project && !lead && <small>{leads?"No project orchestrator":"Orchestrator unavailable"}</small>}
        {(pinnedLead ? [pinnedLead,...members.filter(bot=>bot!==pinnedLead)] : members).map(bot=>{
          const {thread}=bot.chat;
          const run=crew.get(thread.id);
          const name=nameOf(bot);
          const role=roster.get(thread.id);
          const status = botStatus(thread);
          const sources=links?.get(thread.id)?.flatMap(id=>visible.get(id) ?? []);
          return <div className="sp-team-member" key={thread.id}>
            <div className="sp-team-node">
              <button type="button" aria-current={thread.id===active?"page":undefined} onClick={()=>select(bot)}>
                <Icon name={role ? roles[role].icon : bot.profile.icon}/>
                <span><strong>{name}</strong><small>
                  {bot===bots[0] && "Primary · "}{bot===pinnedLead && "Orchestrator · "}
                  {role ? roles[role].title : "No active role"} · {status}
                </small></span>
              </button>
              <div>
                <button type="button" aria-label={"Edit role for "+name} onClick={()=>edit(bot,false,"Rules")}>Role</button>
                <button type="button" aria-label={"Briefing for "+name} onClick={()=>edit(bot,false,"Briefing")}>Briefing</button>
              </div>
            </div>
            {!!run?.children.length && <Crew root={run} name={name} navigate={navigate}/>}
            {sources?.map(source=><button type="button" className="sp-team-source" key={source.id}
              title={source.displayTitle} onClick={()=>navigate(source.id)}>
              <Icon name="ArrowUpRight"/><span>Recap link</span><bdi>{source.displayTitle}</bdi>
            </button>)}
          </div>;
        })}
      </section>;
    })}
  </section>;
}
