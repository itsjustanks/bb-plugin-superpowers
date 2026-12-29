import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { editableText, type Checkout } from "@/lib/project-context";
import { guideDocument, type GuideDocument, type GuideFile } from "@/lib/project-guides";
import { delta } from "@/lib/guide-markdown";
import { GuideEditor } from "./guide-editor";
import { Icon } from "./ui/icon";
import "./project-guide.css";

type Props={
  source:Checkout; file:GuideFile; active:boolean; current:boolean; back:string; close:(saved:boolean)=>void;
};

// BB can unmount the entire project panel when another side tab is opened.
// Keep a few unsaved drafts in this JS session only. Require a fresh owner
// response and the exact same checkout before offering recovery.
const drafts=new Map<string,{text:string;binding:string|null;expires:number}>();
function remember(key:string,text:string,binding:string|null) {
  drafts.delete(key);
  if(drafts.size>=8)drafts.delete(drafts.keys().next().value!);
  drafts.set(key,{text,binding,expires:Date.now()+30*60_000});
}

function Review({before,after}:{before:string;after:string}){
  const {from,to,insert}=delta(before,after);
  const start=from?before.lastIndexOf("\n",from-1)+1:0;
  const end=before.indexOf("\n",to);
  const context=before.slice(to,end<0?undefined:end);
  return <div className="sp-guide-diff">
    {before && <><small>Before</small><pre>{before.slice(start,from)}<del>{before.slice(from,to)}</del>{context}</pre></>}
    <small>After</small><pre>{before.slice(start,from)}<ins>{insert}</ins>{context}</pre>
  </div>;
}

export function ProjectGuide(props:Props){
  const {source,file}=props;
  const scope=JSON.stringify([source.projectId,source.environmentId,source.hostId,source.root,source.branch,file]);
  return <GuideSession key={scope} scope={scope} {...props}/>;
}

function GuideSession({scope,source,file,active,current,back,close}:Props & {scope:string}){
  const [doc,setDoc]=useState<GuideDocument>();
  const [draft,edit]=useState<string>();
  const [error,fail]=useState("");
  const [notice,report]=useState("");
  const [step,move]=useState<"edit"|"discard"|"review">("edit");
  const [busy,wait]=useState(false);
  const write=useRef<AbortController>(undefined);
  const unsaved=useRef<{text:string;binding:string|null}>(undefined);
  // A recovered draft that belongs to another branch stays tied to its
  // original binding, even if the user closes and reopens the pane again.
  const originalBinding=useRef<string>(undefined);
  const saved=useRef(false);
  const heading=useRef<HTMLHeadingElement>(null);
  const changed=draft!==undefined && draft!==(doc?.text??"");
  const valid=draft!==undefined && !!draft.trim() && editableText(draft);

  useLayoutEffect(()=>{
    if(active)heading.current?.focus();
  },[active,step]);
  useEffect(()=>{
    if(!active || !current || doc!==undefined || error)return;
    const controller=new AbortController();
    const {signal}=controller;
    function load(result:GuideDocument){
      if(signal.aborted)return;
      setDoc(result);
      const prior=drafts.get(scope);
      drafts.delete(scope);
      if(prior && prior.expires>Date.now() && prior.text!==result?.text){
        edit(prior.text);
        if(prior.binding!==result.binding || !result.binding){
          originalBinding.current=prior.binding??undefined;
          fail("The file or checkout changed. Copy the recovered draft before reopening.");
        }else report("Recovered an unsaved draft.");
      }else edit(result.text??undefined);
    }
    void guideDocument({action:"open",source,file},signal).then(load).catch(reason=>{
      if(signal.aborted)return;
      fail(reason.message==="409"?"The checkout changed while opening. Reopen to check the latest version.":
        reason.message==="403"?"Only the BB owner can open project guides.":"Couldn’t reach the project. Reopen to retry.");
    });
    return ()=>controller.abort();
  },[active,current,doc,error,scope]);

  useLayoutEffect(()=>()=>{write.current?.abort();},[current]);
  useLayoutEffect(()=>{
    unsaved.current=changed && draft!==undefined?{text:draft,binding:originalBinding.current??doc?.binding??null}:undefined;
  },[changed,draft,doc]);
  useLayoutEffect(()=>()=>{
    if(unsaved.current)remember(scope,unsaved.current.text,unsaved.current.binding);
  },[scope]);
  useLayoutEffect(()=>{
    if(!changed)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true;};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[changed]);

  async function save(){
    if(file===".bb/AGENTS.md" || !doc?.binding || !active || !current || !valid || !changed || error || step!=="review" || write.current)return;
    const controller=write.current=new AbortController();
    wait(true);
    try{
      const result=await guideDocument({action:"save",source,file,binding:doc.binding,revision:doc.revision,text:draft},controller.signal);
      if(controller.signal.aborted)return;
      saved.current=true;
      setDoc(result);edit(result.text??undefined);report("Saved to this checkout.");move("edit");
    }catch(reason){
      fail(reason instanceof Error && reason.message==="409"
        ?"The file or checkout changed. Nothing was saved. Copy your draft and reopen."
        :"The write may have completed. Copy your draft and check the file and branch before trying again.");
      move("edit");
    }finally{
      write.current=undefined;
      wait(false);
    }
  }
  const workspace=file===".bb/AGENTS.md";
  const unverified=doc?.binding===null || (workspace && !!doc);
  const blocked=!current || !!error || unverified;
  return <div className="sp-pr-panels sp-pr-reading">
    <section className="sp-pr-block sp-guide-panel" aria-label={file}>
      <div className="sp-pr-title">
        <button type="button" className="sp-pr-link" disabled={busy}
          onClick={()=>changed?move("discard"):close(saved.current)}><Icon name="ChevronLeft"/>{back}</button>
        {changed && <small>Unsaved changes</small>}
      </div>
      <div>
        <h3 tabIndex={-1} ref={heading}>{file}</h3>
        <small>{source.root}{doc?.branch && " · "+doc.branch}</small>
      </div>
      {error?<p role="alert">{error}</p>:!current?
        <p role="alert">The checkout changed. Copy any edits before closing.</p>:unverified?
        <p role="status">{workspace ? doc?.text==null ?
          "No readable .bb/AGENTS.md in this checkout. It may be missing or unavailable." :
          "Read only. BB can include this file when starting a workspace session." :
          "Read only. BB couldn’t verify this checkout. Choose a ready workspace to edit."}</p>:
        notice && <small role="status">{notice}</small>}
      {step==="discard"?<>
        <p>Discard unsaved changes to {file}?</p>
        <div className="sp-pr-actions">
          <button type="button" onClick={()=>move("edit")}>Keep editing</button>
          <button type="button" onClick={()=>{originalBinding.current=undefined;edit(doc?.text??undefined);move("edit");report("");fail("");}}>Discard edits</button>
        </div>
      </>:draft===undefined?(!blocked && (doc===undefined?<p role="status">Opening guide…</p>:<>
        <p>Couldn’t read this guide. Check for a UTF-8 file up to 128 KiB, or start a new file if it’s missing.</p>
        <button type="button" className="sp-pr-link" onClick={()=>edit("")}><Icon name="Plus"/>New {file}</button>
      </>)):blocked?<textarea readOnly aria-label={changed?"Unsaved Markdown":"Markdown source"} value={draft}/>:
      step==="review"?<>
        <Review before={doc?.text??""} after={draft}/>
        <p>{doc?.revision?"Save to this checkout for everyone who uses it.":"Create only if the file is still missing."} Nothing is committed.</p>
        <div className="sp-pr-actions">
          <button type="button" disabled={busy} onClick={()=>move("edit")}>Keep editing</button>
          <button type="button" className="sp-pr-primary" disabled={busy} onClick={()=>void save()}>
            {busy?"Saving…":doc?.revision?"Save changes":"Create file"}
          </button>
        </div>
      </>:<>
        <GuideEditor text={draft} change={value=>{edit(value);report("");}}/>
        {changed && !valid && <p role="alert">Use nonempty UTF-8 text up to 128 KiB.</p>}
        <div className="sp-pr-actions sp-guide-footer">
          {changed && <button type="button" onClick={()=>move("discard")}>Discard</button>}
          <button type="button" className="sp-pr-primary" disabled={!changed || !valid}
            onClick={()=>move("review")}>Review changes</button>
        </div>
      </>}
    </section>
  </div>;
}
