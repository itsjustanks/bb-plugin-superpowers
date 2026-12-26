import { useLayoutEffect, useRef, useState } from "react";
import {
  experimental_InfoSection as InfoSection, experimental_useThread as useThread, useBbNavigate, useComposer, type PluginMessageActionRegistration,
  type PluginMessageDirectiveProps,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { appendToDraft, ownsDraft, type DraftOwner } from "@/lib/composer-action";
import { cleanLesson, invalidLesson, type ChatKey, type Lessons } from "@/lib/thread-context";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Icon } from "./ui/icon";
import { ThreadContext, type Suggestion } from "./thread-context";

function OpenContext({chat,close,restore,suggestion,source}:{
  chat:ChatKey; close:()=>void; restore?:()=>void; suggestion?:Suggestion; source?:DraftOwner;
}) {
  const composer = useComposer();
  const navigate = useBbNavigate();
  const {thread} = useThread(chat.threadId);
  const name = thread?.id === chat.threadId && thread.projectId === chat.projectId
    ? thread.title || thread.titleFallback : null;
  const [owner] = useState(() => source ?? (composer.scope.kind === "thread" &&
    composer.scope.threadId === chat.threadId && composer.scope.projectId === chat.projectId
    ? {...composer.scope,key:composer.key} : null));
  function add(text:string) {
    try {
      if (owner && appendToDraft(composer,owner,text)) {
        close();
        return;
      }
    } catch { /* The editor can close while a dialog is open. */ }
    toast.error("The chat changed. Open its context again to edit the draft.");
  }
  return <Dialog open onOpenChange={value => { if (!value) close(); }}>
    <DialogContent className="sp-children-dialog sp-notes-dialog gap-0 p-0"
      onCloseAutoFocus={e => { if (restore) e.preventDefault(); }} onAfterCloseAutoFocus={restore}>
      <DialogHeader className="sp-notes-title">
        <DialogTitle>Chat context</DialogTitle>
        <DialogDescription>{name || "Preferences, shared memories and token usage"}</DialogDescription>
      </DialogHeader>
      <ThreadContext {...chat} add={owner ? add : undefined} suggestion={suggestion}
        jump={messageSeq => { close(); navigate.toThread(chat.threadId,{messageSeq}); }} />
    </DialogContent>
  </Dialog>;
}

function Entry({chat,proposal}:{chat:ChatKey;proposal?:Lessons}) {
  const [open, show] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return <>
    <button type="button" className="sp-context-open" ref={button} aria-haspopup="dialog" onClick={() => show(true)}>
      <Icon name="BookOpen" className="size-4" />
      <span>{proposal ? "Review preferences" : "Preferences, memory & usage"}</span>
      <Icon name="ChevronRight" className="size-3.5" />
    </button>
    {open && <OpenContext chat={chat} close={() => show(false)} suggestion={proposal}
      restore={() => button.current?.focus({preventScroll:true})} />}
  </>;
}

export function ContextSection(chat: ChatKey) {
  return <InfoSection label="Chat context">
    <Entry key={chat.threadId+"/"+chat.projectId} chat={chat}/>
  </InfoSection>;
}

// An assistant reply can only propose plain text. Mounting a proposal never
// reads preferences. The owner chooses whether to open, append, edit and save.
export function LessonDirective({message,attributes}:PluginMessageDirectiveProps) {
  const {threadId,projectId} = message;
  const proposal = {doing:cleanLesson(attributes.do ?? ""),avoid:cleanLesson(attributes.avoid ?? "")};
  if (!projectId || Object.keys(attributes).some(k => k !== "do" && k !== "avoid") ||
    invalidLesson(proposal) || (!proposal.doing && !proposal.avoid)) {
    return <span>Highlight a short preference to review it in Chat context.</span>;
  }
  return <div className="sp-lesson-inline">
    <small>Suggested for this chat</small>
    {proposal.doing && <div><strong>Do</strong> {proposal.doing}</div>}
    {proposal.avoid && <div><strong>Avoid</strong> {proposal.avoid}</div>}
    <Entry key={JSON.stringify([threadId,projectId,message.id,proposal])} chat={{threadId,projectId}} proposal={proposal}/>
  </div>;
}

type Request = {owner:DraftOwner; selected:string; fromMessage:number};
type Listener = (request:Request) => void;
const listeners = new Map<string,Set<Listener>>();

export const rememberSelection: PluginMessageActionRegistration = {
  id:"remember-selection", title:"Remember for this chat", icon:"BookOpen",
  experimental_surfaces:["thread-view"],
  experimental_selectionItem({selection,message,composer}) {
    const fromMessage = message.experimental_messageSeq;
    if (!message.experimental_settled || !Number.isSafeInteger(fromMessage) || fromMessage < 1 ||
      (message.role !== "user" && message.role !== "assistant") ||
      composer?.scope.kind !== "thread" || composer.scope.threadId !== message.threadId)
      return null;
    const selected = cleanLesson(selection.text);
    if (!selected) return null;
    const owner = {...composer.scope,key:composer.key};
    return {label:"Remember for this chat…", run() {
      const issue = invalidLesson({doing:selected,avoid:""});
      if (issue) { toast.error(issue); return; }
      const list = listeners.get(owner.threadId);
      if (list?.size !== 1 || !ownsDraft(composer,owner)) {
        toast.error("Open this chat in one pane to review the selected text.");
        return;
      }
      list.forEach(open => open({owner,selected,fromMessage}));
    }};
  },
};

export function ReviewSelection({threadId,projectId}:ChatKey) {
  const [request, set] = useState<Request>();
  useLayoutEffect(() => {
    const list = listeners.get(threadId) ?? new Set<Listener>();
    const open = (next:Request) => { if (next.owner.projectId === projectId) set(next); };
    list.add(open);
    listeners.set(threadId,list);
    return () => {
      list.delete(open);
      if (!list.size) listeners.delete(threadId);
      set(undefined);
    };
  },[threadId,projectId]);
  if (!request || request.owner.threadId !== threadId || request.owner.projectId !== projectId) return null;
  return <OpenContext chat={{threadId,projectId}} source={request.owner} close={() => set(undefined)}
    suggestion={{selected:request.selected,fromMessage:request.fromMessage}} />;
}
