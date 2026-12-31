import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { visibleThreads } from "./assistant-context";
import type { RuleState } from "./assistant-rules";
import { TEAM_LINKS } from "./assistant-contract";

// Only resolve current pins and explicit, enabled briefing links. This
// owner-only view has no reason to load a chat, recap or private note.
export function registerTeamLinks(bb: BbPluginApi, pins: () => Promise<string[] | null>,
  active: ReadonlyMap<string, RuleState>) {
  if (!bb.http?.route || !bb.http.experimental_caller) return;
  const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
  const empty=(status:number)=>new Response(null,{status,headers});
  bb.http.route("GET", TEAM_LINKS, async c=>{
    if (bb.http.experimental_caller(c).kind!=="owner") return empty(403);
    try {
      const enabled=(await pins())?.flatMap(id=>{
        const value=active.get(id);
        return value?.rules.enabled && value.rules.checkThreads && value.rules.links.length ? [value] : [];
      });
      if (!enabled) return empty(503);
      if (!enabled.length) return Response.json([], {headers});
      const ids=new Set(enabled.flatMap(v=>[v.threadId,...v.rules.links]));
      const rows=await visibleThreads(bb.sdk,[...ids]);
      const current=await pins();
      if (!current) return empty(503);
      const links=enabled.flatMap(value=>{
        const {threadId,rules}=value;
        const row=rows.get(threadId);
        if (!row || row.parentThreadId || row.sourceThreadId || row.originKind==="fork" ||
          active.get(threadId)!==value || !current.includes(threadId)) return [];
        return [{threadId, links:rules.links.filter(id=>rows.has(id))}];
      });
      return Response.json(links,{headers});
    } catch { return empty(503); }
  });
}
