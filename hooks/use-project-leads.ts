import { createContext, useContext, useMemo, useRef } from "react";
import { experimental_useRpcQuery, useRpc, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { shortcutIds } from "@/lib/assistant";
import { leadRpc } from "@/lib/project-lead-contract";
import { projectLeads } from "@/lib/project-leads";

export function useProjectLeads(threads:readonly Thread[], bots:unknown, enabled=true) {
  const rpc=useRpc<typeof leadRpc>();
  const {data,refetch,error,isLoading}=experimental_useRpcQuery({contract:leadRpc,method:"project_leads_get",input:null,enabled});
  const saving=useRef(false);
  const leads=useMemo(()=>enabled && data
    ? projectLeads(threads,data.replacements,data,shortcutIds(bots)) : null,[data,bots,threads,enabled]);
  async function choose(projectId:string,threadId:string|null) {
    if (saving.current || !data) return;
    saving.current=true;
    try {
      const result=await rpc.call("project_lead_set",{projectId,threadId,revision:data.revision});
      if (!result.ok) toast.error("The project lead changed on another device. Check the new choice.");
      else toast.success(threadId?"Project lead saved":"Using the automatic project lead");
    } catch { toast.error("Couldn’t confirm the project lead. Check the active parent chats."); }
    finally {
      try { await refetch(); }
      catch { toast.error("Reopen this project to refresh the lead chat."); }
      finally { saving.current=false; }
    }
  }
  return {leads,choose,error,isLoading,refetch,replacements:data?.replacements};
}

const ProjectLeadsContext=createContext<ReturnType<typeof useProjectLeads>|null>(null);
export const ProjectLeadsProvider=ProjectLeadsContext.Provider;
export const useSidebarLeads=()=>useContext(ProjectLeadsContext);
