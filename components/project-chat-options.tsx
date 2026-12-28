import type { PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { providerLabel } from "@/lib/provider-sessions";

/** A review or checklist targets an exact chat, even after a provider switch. */
export function ProjectChatOptions({threads}:{threads:Thread[]}) {
  const seen=new Set<string>();
  const repeated=new Set<string>();
  for(const t of threads) {
    if (seen.has(t.displayTitle)) repeated.add(t.displayTitle);
    seen.add(t.displayTitle);
  }
  return <>
    <option value="">Choose a chat</option>
    {threads.map(t=><option key={t.id} value={t.id}>
      {t.displayTitle}{repeated.has(t.displayTitle) && " · "+providerLabel(t.providerId)+" · "+t.id}
    </option>)}
  </>;
}
