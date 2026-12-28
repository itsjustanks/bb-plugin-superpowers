import type { Lead } from "@/lib/project-leads";
import { providerLabel } from "@/lib/provider-sessions";
import { Icon } from "./ui/icon";

// Keep one row for the lead, including its real child disclosure. Never nest
// the selector or a second link inside the chat navigation button.
export function LeadPicker({lead,choose}:{lead:Lead;choose:(id:string|null)=>void}) {
  const {thread,automatic,candidates}=lead;
  if (candidates.length===1 && !lead.saved) return <span className="sp-pr-role">Lead</span>;
  const names=candidates.map(chat=>[chat.displayTitle,providerLabel(chat.providerId),chat.environment?.name].filter(Boolean).join(" · "));
  const seen=new Set<string>();
  const repeated=new Set<string>();
  for(const name of names) {
    if (seen.has(name)) repeated.add(name);
    seen.add(name);
  }
  return <label className="sp-pr-pick" title="Choose which parent chat opens with this project">
    <span>Lead</span><Icon name="ChevronDown"/>
    <select aria-label="Choose project lead" value={lead.saved && !lead.unavailable ? thread.id : ""}
      onChange={e=>choose(e.target.value || null)}>
      <option value="">Automatic · {automatic.displayTitle}</option>
      {candidates.map((t,i)=><option key={t.id} value={t.id}>
        {names[i]}{repeated.has(names[i]!) ? " · "+t.id : ""}
      </option>)}
    </select>
  </label>;
}
