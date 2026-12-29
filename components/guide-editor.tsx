import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  blocks, delta, display, formatSpan, fromTextarea, lineEnding, patch, replaceSpan, selectedRun,
  splitBlock, validLink, type Block, type Mark, type Span,
} from "@/lib/guide-markdown";
import { maxContent } from "@/lib/project-context";
import { Input } from "./ui/input";

const styles:Record<string,string>={
  paragraph:"Paragraph", h1:"Heading 1", h2:"Heading 2", h3:"Heading 3", h4:"Heading 4", h5:"Heading 5",
  h6:"Heading 6", bullet:"Bulleted list", number:"Numbered list",
};
const buttons={bold:<b>B</b>,italic:<i>I</i>,code:<code>&lt;/&gt;</code>,link:"Link"};
const zero={from:0,to:0};
type Cursor=Span & {index:number};

function selection(el:HTMLElement) {
  const selected=el.ownerDocument.getSelection();
  if(!selected?.rangeCount)return;
  const range=selected.getRangeAt(0);
  if(!el.contains(range.commonAncestorContainer))return;
  const left=range.cloneRange();
  left.selectNodeContents(el);
  left.setEnd(range.startContainer,range.startOffset);
  const from=left.toString().length;
  return {from,to:from+range.toString().length};
}

function focus(el:HTMLElement,{from,to}:Span){
  el.focus({preventScroll:true});
  const range=document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  for(let node=walker.nextNode();node;node=walker.nextNode()){
    const n=node.textContent?.length??0;
    if(from>=0 && from<=n)range.setStart(node,from);
    if(to<=n){range.setEnd(node,to);break;}
    from-=n;to-=n;
  }
  const selected=document.getSelection();
  selected?.removeAllRanges();
  selected?.addRange(range);
}

// The browser owns its IME, caret and selection. Paint only literal text and
// known tags. Never parse clipboard HTML or read back browser-generated markup.
function Line({block,index,select,change,enter,erase,format}:{
  block:Block;index:number;select:(span:Span)=>void;
  change:(raw:string,caret:number)=>void;enter:(span:Span)=>void;erase:()=>void;format:(mark:Mark)=>void;
}){
  const ref=useRef<HTMLDivElement>(null);
  const composing=useRef(false);
  const before=useRef<Span>(undefined);
  // Mobile keyboards can send paragraph changes without a keydown.
  const onEnter=useRef(enter);
  useLayoutEffect(()=>{onEnter.current=enter;});
  useLayoutEffect(()=>{
    const el=ref.current!;
    function prepare(event:InputEvent){
      const range=selection(el);
      before.current=range;
      if(range && (event.inputType==="insertParagraph" || event.inputType==="insertLineBreak")){
        event.preventDefault();
        onEnter.current(range);
      }
    }
    el.addEventListener("beforeinput",prepare);
    return ()=>el.removeEventListener("beforeinput",prepare);
  },[]);
  useLayoutEffect(()=>{
    const el=ref.current!;
    const nodes=block.runs.map(run=>{
      if(!run.mark)return document.createTextNode(run.text);
      const node=document.createElement(({bold:"strong",italic:"em",link:"span",code:"code"})[run.mark]!);
      if(run.url)node.title=run.url;
      node.textContent=run.text;
      return node;
    });
    el.replaceChildren(...nodes);
  },[block.raw]);
  function capture(){
    const range=selection(ref.current!);
    if(range){before.current=range;select(range);}
  }
  function input(){
    const el=ref.current!, old=display(block), next=el.textContent??"";
    if(next===old)return;
    const edit=delta(old,next,before.current?.from);
    before.current=undefined;
    change(replaceSpan(block,edit,edit.insert),selection(el)?.to??edit.from+edit.insert.length);
  }
  return <div className="sp-guide-row" data-style={block.kind}>
    {["bullet","number"].includes(block.kind) && <span aria-hidden="true">{block.kind==="bullet"?"•":block.prefix.trim()}</span>}
    <div ref={ref} role="textbox" tabIndex={0} data-line={index} aria-label={styles[block.kind]+" "+(index+1)}
      contentEditable="plaintext-only" spellCheck onFocus={capture} onPointerUp={capture} onKeyUp={capture}
      onCompositionStart={()=>{composing.current=true;}}
      onCompositionEnd={()=>{composing.current=false;input();}}
      onInput={()=>{if(!composing.current)input();}}
      onDrop={event=>event.preventDefault()}
      onPaste={event=>{
        event.preventDefault();
        const span=selection(event.currentTarget);
        const value=event.clipboardData.getData("text/plain");
        if(span && value)change(replaceSpan(block,span,value),span.from+value.length);
      }}
      onKeyDown={event=>{
        if(composing.current || event.nativeEvent.isComposing)return;
        const span=selection(event.currentTarget);
        if(!span)return;
        if(event.key==="Enter"){event.preventDefault();enter(span);}
        if(event.key==="Backspace" && !span.to && !display(block)){event.preventDefault();erase();}
        const key=event.key.toLowerCase();
        if((event.metaKey || event.ctrlKey) && ["b","i","k"].includes(key)){
          event.preventDefault();
          format(key==="b"?"bold":key==="i"?"italic":"link");
        }
      }}/>
  </div>;
}

export function GuideEditor({text,change}:{text:string;change:(value:string)=>void}) {
  const rows=useMemo(()=>text.length>maxContent?null:blocks(text),[text]);
  const [source,mode]=useState(false);
  const [cursor,select]=useState<Cursor>({index:0,...zero});
  const [url,link]=useState<string>();
  const [notice,say]=useState("");
  const root=useRef<HTMLDivElement>(null);
  const pending=useRef<Cursor>(undefined);
  const history=useRef<string[]>([]);
  const visual=!!rows && !source;
  const block=rows?.[cursor.index];
  const active=block && selectedRun(block,cursor);
  const headings=useMemo(()=>rows?.flatMap((row,index)=>
    /^h[1-6]$/.test(row.kind) && display(row).trim() ? [{index,label:display(row).slice(0,96)}] : [])??[],[rows]);

  useLayoutEffect(()=>{
    const next=pending.current;
    if(!next)return;
    pending.current=undefined;
    if(!visual){
      const field=root.current!.querySelector("textarea")!;
      field.focus();
      field.setSelectionRange(next.from,next.to);
      return;
    }
    const target=root.current!.querySelector<HTMLElement>('[data-line="'+next.index+'"]');
    if(target){
      focus(target,next);
      if(!next.to)target.scrollIntoView?.({block:"nearest"});
    }
    else root.current!.querySelector<HTMLButtonElement>(".sp-guide-raw")?.focus();
  },[text,visual,cursor]);

  function update(value:string,position:Cursor) {
    say("");link(undefined);
    if(value!==text){
      history.current.push(text);
      if(history.current.length>40)history.current.shift();
      change(value);
    }
    pending.current=position;
    select({...position});
  }
  function undo(){
    const previous=history.current.pop();
    if(previous===undefined)return;
    link(undefined);
    pending.current=cursor;
    change(previous);
  }
  function mark(kind:Mark,destination?:string){
    if(!block || !active)return say("Select text within one style to format it.");
    if(kind==="link" && !destination && (active.run.url || cursor.to!==cursor.from)){
      link(active.run.url??"");say("");return;
    }
    const span=active.run.url && destination?
      {from:active.start,to:active.start+active.run.text.length}:cursor;
    const raw=formatSpan(block,span,kind,destination);
    if(raw===undefined)return say("Select a word or phrase within one style.");
    update(patch(text,block,raw),{...span,index:cursor.index});
  }
  function showSource(start:number,end=start){
    if(!visual)return;
    const offset=(n:number)=>text.slice(0,n).replace(/\r\n/g,"\n").length;
    pending.current={index:0,from:offset(start),to:offset(end)};
    link(undefined);say("");mode(true);
  }

  return <div ref={root} className="sp-guide" onKeyDown={event=>{
    if(visual && url===undefined && (event.metaKey || event.ctrlKey) && event.key.toLowerCase()==="z"){
      event.preventDefault();undo();
    }
  }}>
    <div className="sp-guide-tools">
      <div role="group" aria-label="Editor mode">
        <button type="button" disabled={!rows} aria-pressed={visual} onClick={()=>mode(false)}>Visual</button>
        <button type="button" aria-pressed={!visual} onClick={()=>showSource(block?.start??0)}>Source</button>
      </div>
      {visual && headings.length>1 && <select className="sp-guide-jump" aria-label="Jump to heading" value=""
        onChange={event=>{
          const index=Number(event.target.value);
          if(event.target.value && headings.some(h=>h.index===index))update(text,{index,...zero});
        }}>
        <option value="" disabled>Jump to heading</option>
        {headings.map(h=><option key={h.index} value={h.index}>{h.label}</option>)}
      </select>}
      {visual && <div role="group" aria-label="Format text">
        <select aria-label="Block style" value={block?.kind??"paragraph"} disabled={!block || block.kind==="source"}
          onChange={event=>{
            if(!block)return;
            const value=event.target.value;
            const prefix=value==="number"?"1. ":value==="bullet"?"- ":value.startsWith("h")?"#".repeat(Number(value[1]))+" ":"";
            update(patch(text,block,prefix+block.raw.slice(block.prefix.length)),cursor);
          }}>
          {Object.entries(styles).map(([key,name])=><option key={key} value={key}>{name}</option>)}
        </select>
        {(Object.keys(buttons) as Mark[]).map(kind=><button key={kind} type="button"
          aria-label={kind==="code"?"Inline code":kind[0]!.toUpperCase()+kind.slice(1)}
          aria-pressed={active?.run.mark===kind} onMouseDown={event=>event.preventDefault()}
          onClick={()=>mark(kind)}>{buttons[kind]}</button>)}
        <button type="button" disabled={!history.current.length} onClick={undo}>Undo</button>
      </div>}
      {url!==undefined && <form onSubmit={event=>{event.preventDefault();mark("link",url);}}>
        <Input autoFocus aria-label="Link destination" placeholder="URL or relative path" maxLength={2048}
          value={url} onChange={event=>link(event.target.value)}/>
        <button type="submit" disabled={!validLink(url)}>Apply</button>
        {active?.run.url && <button type="button" onClick={()=>{
          const raw=block && formatSpan(block,cursor,"link");
          if(block && raw!==undefined)update(patch(text,block,raw),cursor);
        }}>Unlink</button>}
        <button type="button" onClick={()=>link(undefined)}>Cancel</button>
      </form>}
      {notice && <small role="status">{notice}</small>}
    </div>
    {!visual?<>{!rows && <small>Large document. Edit the Markdown directly.</small>}
      <textarea aria-label="Markdown source" spellCheck={false} value={text.replace(/\r\n?/g,"\n")}
        onChange={event=>{history.current=[];change(fromTextarea(text,event.target.value));}}/></>:
    <div className="sp-guide-paper" data-empty={!text || undefined}>
      {rows.map((row,index)=>{
        if(row.kind==="source")return <button type="button" key={index} className="sp-guide-raw"
          onClick={()=>showSource(row.start,row.end)}>
          <small>Edit in source</small><code>{text.slice(row.start,row.end)}</code>
        </button>;
        return <Line key={index} block={row} index={index}
          select={range=>{select({index,...range});say("");link(undefined);}}
          change={(raw,caret)=>update(patch(text,row,raw),{index,from:caret,to:caret})}
          enter={range=>{
            if(row.prefix && !display(row))update(patch(text,row,""),{index,...zero});
            else update(patch(text,row,splitBlock(row,range,lineEnding(text))),{index:index+1,...zero});
          }}
          erase={()=>{
            const prior=rows[index-1];
            if(row.prefix)update(patch(text,row,""),{index,...zero});
            else if(prior){
              const pos=display(prior).length;
              update(text.slice(0,prior.end)+text.slice(row.end),{index:index-1,from:pos,to:pos});
            }
          }}
          format={mark}/>;
      })}
      <button type="button" className="sp-pr-link" onClick={()=>
        update(text+lineEnding(text),{index:rows.length,...zero})}>+ Paragraph</button>
    </div>}
  </div>;
}
