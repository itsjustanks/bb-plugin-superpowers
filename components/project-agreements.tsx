import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { MAX_AGREEMENT, sharedAgreement, type MemoryIndex } from "@/lib/project-memory";
import { LESSON_LIMIT } from "@/lib/thread-context";
import { Icon } from "./ui/icon";

type PrivateIndex = Extract<MemoryIndex,{source:"private"}>;
type Rule = {id:number; separator:string; text:string};
type Kind = "Do" | "Don’t";
const labels={Do:"Do’s","Don’t":"Don’ts"};

// The wire format is still plain text. Keep existing line endings, blank
// lines, indentation, duplicates and punctuation when editing another rule.
function rules(value:string):Rule[]{
  const parts=value.split(/((?:\r\n?|\n)(?:[ \t]*(?:\r\n?|\n))*)/);
  const rows:Rule[]=[];
  for(let i=0;i<parts.length;i+=2){
    rows.push({id:i,separator:parts[i-1]??"",text:parts[i]!});
  }
  return rows;
}

function serialize(rows:Rule[]){
  return rows.map(({separator,text},index)=>(index?separator:"")+text).join("").trim();
}

export function AgreementList({kind,value}:{kind:Kind;value:string}){
  return <div className="sp-rules-list">
    <strong>{labels[kind]}</strong>
    {value?<ul aria-label={labels[kind]}>{rules(value).map(row=>
      <li key={row.id} className="sp-memory-text">{row.text}</li>)}</ul>:<p>None yet</p>}
  </div>;
}

function RuleFields({kind,rows,update,limit,disabled}:{
  kind:Kind;rows:Rule[];update:(next:Rule[])=>void;limit:number;disabled:boolean;
}){
  const caption=useId();
  const nextId=useRef(rows.length*2);
  const focus=useRef<number|null>(null);
  const list=useRef<HTMLDivElement>(null);
  const add=useRef<HTMLButtonElement>(null);
  const length=serialize(rows).length;
  useLayoutEffect(()=>{
    if(focus.current===null)return;
    const field=list.current?.querySelectorAll("textarea")[focus.current];
    (field??add.current)?.focus();
    focus.current=null;
  },[rows]);

  function insert(index:number){
    focus.current=index;
    update([...rows.slice(0,index),{id:nextId.current++,separator:"\n",text:""},...rows.slice(index)]);
  }
  function remove(index:number){
    focus.current=Math.min(index,rows.length-2);
    update(rows.filter((_,i)=>i!==index));
  }
  return <div className="sp-rules-fields" ref={list} role="group" aria-labelledby={caption}>
    <div className="sp-pr-title">
      <strong id={caption}>{labels[kind]}</strong>
      <small data-over={length>limit || undefined}>{length} / {limit}</small>
    </div>
    {rows.map((row,i)=><div key={row.id} className="sp-rule-field">
      <textarea rows={2} autoFocus={kind==="Do" && i===0} disabled={disabled}
        aria-label={kind+" rule "+(i+1)} placeholder={kind==="Do"?"What works well?":"What should we avoid?"}
        value={row.text} onChange={event=>{
          const text=event.currentTarget.value;
          update(rows.map(r=>r.id===row.id?{...r,text}:r));
        }} onKeyDown={event=>{
          const field=event.currentTarget;
          if(event.key==="Enter" && !event.nativeEvent.isComposing && !event.shiftKey &&
            field.selectionStart===field.value.length && field.value.trim()){
            event.preventDefault();insert(i+1);
          }
        }}/>
      <button type="button" aria-label={"Remove "+kind+" rule "+(i+1)}
        disabled={disabled} onClick={()=>remove(i)}><Icon name="X"/></button>
    </div>)}
    <button type="button" ref={add} className="sp-pr-link" disabled={disabled}
      onClick={()=>insert(rows.length)}><Icon name="Plus"/>Add {kind} rule</button>
  </div>;
}

type EditorProps={
  initial:PrivateIndex;
  busy:boolean;
  blocked:boolean;
  cancel:()=>void;
  fail:(reason:string)=>void;
  save:(values:Pick<PrivateIndex,"dos"|"donts"|"enabled">)=>void;
  children:ReactNode;
};

export function AgreementEditor({initial,busy,blocked,cancel,fail,save,children}:EditorProps){
  const hint=useId();
  const [positive,setPositive]=useState(()=>rules(initial.dos));
  const [negative,setNegative]=useState(()=>rules(initial.donts));
  const [enabled,setEnabled]=useState(initial.enabled && initial.canShare);
  const limit=enabled?LESSON_LIMIT:MAX_AGREEMENT;
  return <form className="sp-work-form" aria-label="Edit agreements" onKeyDown={event=>{
    if(event.key==="Escape" && !busy && !event.nativeEvent.isComposing){
      event.preventDefault();event.stopPropagation();cancel();
    }
  }} onSubmit={event=>{
    event.preventDefault();
    if(blocked || busy)return;
    const dos=serialize(positive),donts=serialize(negative);
    if(Math.max(dos.length,donts.length)>MAX_AGREEMENT){
      fail(`Shorten each list to ${MAX_AGREEMENT} characters.`);return;
    }
    const issue=enabled && sharedAgreement(dos,donts).error;
    if(issue){fail(issue);return;}
    save({dos,donts,enabled});
  }}>
    <p>One rule per line. Keep credentials out of agreements.</p>
    <RuleFields kind="Do" rows={positive} update={setPositive} limit={limit} disabled={busy}/>
    <RuleFields kind="Don’t" rows={negative} update={setNegative} limit={limit} disabled={busy}/>
    <div className="sp-memory-share">
      <label><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.currentTarget.checked)}
        disabled={busy || !initial.canShare} aria-describedby={hint}/>Share agreements with all project chats</label>
      <small id={hint}>{!initial.canShare?"Sharing is unavailable. Saving keeps these rules private.":
        enabled?`Saving shares both lists with agents. Each list can have up to ${LESSON_LIMIT} characters.`:
        "Saving keeps both lists private."} Chats may retain earlier agreements.</small>
    </div>
    {children}
  </form>;
}
