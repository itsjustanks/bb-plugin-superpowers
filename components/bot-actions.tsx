import { useMemo, useRef, useState, type ComponentProps } from "react";
import {
  experimental_ProviderModelPicker as Picker, experimental_useSidebarThreads, useBbNavigate, useComposer,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { activitySummary, indexBotWork } from "@/lib/bot-work";
import { appendToDraft, ownsDraft, type Addition, type DraftOwner } from "@/lib/composer-action";
import { providerLabel } from "@/lib/provider-sessions";
import { Connections } from "./chat-actions";
import { SwarmForm } from "./agent-swarm";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { Icon } from "./ui/icon";
import "./bot-actions.css";

const checkIn = "Check my current priorities. Use the permitted BB project and chat directory to find work that needs a decision. " +
  "Show up to three items with project, owner chat, evidence and the next action. Prefer a compact inline card. " +
  "If access is limited, say so. Don’t open unrelated messages, send anything or start work.";
const connect = "Help me connect an app in BB. First check which MCP connections this chat can use and whether a suitable one exists. " +
  "Show the account, scope and permissions to review in BB. Don’t ask for tokens in chat, change access or call external tools.";
type Selection=ComponentProps<typeof Picker>["value"];

function same(a:Selection,b:Selection) {
  return a.model===b.model && a.providerId===b.providerId && a.reasoningLevel===b.reasoningLevel &&
    (a.serviceTier??"default")===(b.serviceTier??"default");
}

function ModelChoice({owner,providerId,close}:{owner:DraftOwner;providerId:string;close:()=>void}) {
  const c=useComposer();
  const choice=c.selection;
  const original=useRef(choice);
  const [value,select]=useState<Selection>();
  const [busy,wait]=useState(false);
  const started=useRef(false);
  const [error,warn]=useState("");
  const changed=value && value.providerId!==providerId;
  if(!choice?.model || !choice.providerId || choice.providerId!==providerId || !ownsDraft(c,owner))
    return <p role="status">Use BB’s model picker to review the current handoff.</p>;
  const selected={providerId:choice.providerId,model:choice.model,reasoningLevel:choice.reasoningLevel??"",
    ...(choice.serviceTier?{serviceTier:choice.serviceTier}:{})};
  const stale=()=>!ownsDraft(c,owner) || c.isSubmitting || !original.current ||
    c.selection?.providerId!==original.current.providerId || c.selection?.model!==original.current.model ||
    c.selection?.reasoningLevel!==original.current.reasoningLevel || c.selection?.serviceTier!==original.current.serviceTier;
  async function apply() {
    if(!value || started.current)return;
    if(stale()){warn("The draft or model changed. Reopen bot controls to review it.");return;}
    started.current=true;
    wait(true);
    try {
      const result=await c.setSelection(value);
      if(!result.providerId || !result.model || !same(value,{providerId:result.providerId,model:result.model,
        reasoningLevel:result.reasoningLevel??"",serviceTier:result.serviceTier})) {
        toast.info("BB adjusted the selection. Check the model and draft before sending.");
      } else {
        toast.success(changed?"Handoff prepared. Check the draft before sending.":"Model updated");
      }
      close();
    } catch {
      warn("Couldn’t confirm the model. Check BB’s picker before trying again.");
    } finally {started.current=false;wait(false);}
  }
  return <section className="sp-bot-model">
    <Picker value={value??selected} onChange={select} disabled={busy} routing={owner.environmentId?
      {kind:"environment",environmentId:owner.environmentId}:{kind:"project",projectId:owner.projectId}}/>
    <p>{changed?"Sending starts a new BB chat. The original bot keeps its inbox, rules, callbacks and connected accounts. Review any files before sending.":
      "A new model stays in this chat. Switching provider prepares a handoff. Nothing is sent here."}</p>
    {error && <p role="alert">{error}</p>}
    <button type="button" disabled={!value || busy || same(value,selected) || !!error}
      onClick={()=>void apply()} className="sp-bot-apply">{busy?"Applying…":changed?"Prepare handoff":"Use model"}</button>
  </section>;
}

function BotActivity({owner,close}:{owner:DraftOwner;close:()=>void}) {
  const {threads,status}=experimental_useSidebarThreads({experimental_lifecycles:["active"]});
  const nav=useBbNavigate();
  const work=useMemo(()=>status==="ready"?indexBotWork(threads)(owner.threadId):null,[threads,status,owner.threadId]);
  if(!work || work.bot.projectId!==owner.projectId)return null;
  const first=[...work.needs,...work.running,...work.queued].find(r=>r.thread.id!==owner.threadId);
  return <div className="sp-bot-today">
    <div><strong>Activity</strong><span>{activitySummary(work)||"No work waiting"}</span></div>
    {first && <button type="button" onClick={()=>{close();nav.toThread(first.thread.id);}}>
      <Icon name="GitBranch"/><span>{first.thread.displayTitle}</span><Icon name="ArrowUpRight"/>
    </button>}
  </div>;
}

type Page="home"|"apps"|"model"|"swarm";
export function BotActions({owner,label,providerId,icon}:{owner:DraftOwner;label:string;providerId:string;icon:string}) {
  const composer=useComposer();
  const nav=useBbNavigate();
  const [page,show]=useState<Page>();
  const [error,warn]=useState("");
  const trigger=useRef<HTMLButtonElement>(null);
  const controls=useRef<HTMLDivElement>(null);
  const pressing=useRef(false);
  const returnTo=useRef<"editor"|"button"|"none">("button");
  const close=()=>show(undefined);
  function go(next:Page) {
    show(next);
    warn("");
    requestAnimationFrame(()=>controls.current?.querySelector<HTMLButtonElement>("button")?.focus({preventScroll:true}));
  }
  function add(part:Addition) {
    if(pressing.current)return;
    pressing.current=true;
    try {
      if(!appendToDraft(composer,owner,part))throw Error();
      returnTo.current="editor";
      close();
    } catch { pressing.current=false;warn("This draft changed. Reopen bot controls."); }
  }
  function restore() {
    if(returnTo.current==="editor" && ownsDraft(composer,owner)) {
      try{composer.focus();}catch{/* The chat has closed. */}
    } else if(returnTo.current==="button")trigger.current?.focus({preventScroll:true});
  }
  const provider=providerLabel(providerId);
  return <>
    <button type="button" className="sp-bot-identity" title={label+" · "+provider} aria-label={"Bot actions · "+label}
      aria-haspopup="dialog" ref={trigger} onClick={()=>{
        if(!ownsDraft(composer,owner))return;
        pressing.current=false;
        returnTo.current="button";
        warn("");
        show("home");
      }}>
      <Icon name={icon} className="size-4"/><span className="truncate">{label}</span><Icon name="ChevronDown" className="size-3"/>
    </button>
    {page && <Dialog open onOpenChange={value=>{if(!value)close();}}>
      <DialogContent className="sp-bot-command" hideCloseButton onCloseAutoFocus={e=>e.preventDefault()} onAfterCloseAutoFocus={restore}>
        <header>
          {page!=="home" && <button type="button" aria-label="Back to bot" onClick={()=>go("home")}><Icon name="ArrowLeft"/></button>}
          <div><DialogTitle>{page==="model"?"Model and provider":page==="apps"?"MCP Apps":page==="swarm"?"Agent swarm":label}</DialogTitle>
            <DialogDescription>{page==="home"?provider+" · Review work or prepare a draft.":label+" · "+provider}</DialogDescription></div>
          <button type="button" aria-label="Close bot actions" onClick={close}><Icon name="X"/></button>
        </header>
        <div className="sp-bot-command-body" ref={controls} key={page}>
          {page==="swarm"?<SwarmForm owner={owner} done={()=>{returnTo.current="editor";close();}}/>:
            page==="model"?<ModelChoice owner={owner} providerId={providerId} close={close}/>:
            page==="apps"?<div className="sp-extra-action">
              <button type="button" className="sp-action-row" disabled={composer.isSubmitting} onClick={()=>add(connect)}>
                <Icon name="Plus"/><span>Connect an app<small>Prepare a request to review the setup</small></span>
              </button>
              <Connections owner={owner} add={add} leave={()=>{returnTo.current="none";close();}}/>
            </div>:
            <>
              <BotActivity owner={owner} close={()=>{returnTo.current="none";close();}}/>
              <div className="sp-bot-links">
                <button type="button" disabled={composer.isSubmitting} onClick={()=>add(checkIn)}>
                  <Icon name="ListTodo"/><span>What needs me?<small>Draft a check-in across permitted projects</small></span><Icon name="Plus"/>
                </button>
                <button type="button" onClick={()=>go("swarm")} disabled={composer.isSubmitting}>
                  <Icon name="GitBranch"/><span>Agent swarm<small>Plan or delegate across subthreads</small></span><Icon name="ChevronRight"/>
                </button>
                <button type="button" onClick={()=>go("apps")}>
                  <Icon name="Plug"/><span>MCP Apps<small>Check access or connect an app</small></span><Icon name="ChevronRight"/>
                </button>
                <button type="button" onClick={()=>go("model")}>
                  <Icon name="Layers"/><span>Model and provider<small>{composer.selection?.model||provider}</small></span><Icon name="ChevronRight"/>
                </button>
                <button type="button" onClick={()=>{returnTo.current="none";close();nav.toPluginPanel("project");}}>
                  <Icon name="Folder"/><span>Projects<small>Open chats, tasks and files</small></span><Icon name="ArrowUpRight"/>
                </button>
              </div>
            </>}
          {error && <p role="alert">{error}</p>}
        </div>
      </DialogContent>
    </Dialog>}
  </>;
}
