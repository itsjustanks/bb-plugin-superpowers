import type { Lead } from "@/lib/project-leads";
import { providerLabel } from "@/lib/provider-sessions";
import { Icon } from "./ui/icon";
import "./project-lead.css";

export function projectOrchestratorLabel(title:string) {
  if(title.endsWith(" (Orchestrator)"))return title;
  return `Project orchestrator (${title})`;
}

// The adjacent navigation button already shows the chat name. Keep the
// native picker separate so choosing a parent never opens it or its children.
export function LeadPicker({lead,choose,label="Change"}:{lead:Lead;label?:string;choose:(id:string|null)=>void}) {
  const {thread,automatic,candidates}=lead;
  const title=projectOrchestratorLabel(thread.displayTitle);
  if (candidates.length===1 && !lead.saved) return null;
  const names=candidates.map(chat=>[chat.displayTitle,providerLabel(chat.providerId),chat.environment?.name].filter(Boolean).join(" · "));
  const seen=new Set<string>();
  const repeated=new Set<string>();
  for(const name of names) {
    if (seen.has(name)) repeated.add(name);
    seen.add(name);
  }
  return <label className="sp-pr-pick" title={title}>
    <span>{label}</span><Icon name="ChevronDown"/>
    <select key={thread.projectId} aria-label="Choose project orchestrator" value={lead.saved && !lead.unavailable ? thread.id : ""}
      onChange={e=>{
        const select=e.currentTarget;
        if (select.selectedIndex===0) choose(null);
        else if (candidates.some(t=>t.id===select.value && t.projectId===thread.projectId)) choose(select.value);
      }}>
      <option value="">Automatic · {automatic.displayTitle}</option>
      {candidates.map((t,i)=><option key={t.id} value={t.id}>
        {names[i]}{repeated.has(names[i]!) ? " · "+t.id : ""}
      </option>)}
    </select>
  </label>;
}
