// Markdown is the document. Visual rows are disposable views of source ranges,
// never a tree that has to be serialized back into the original document.
export type Mark = "bold" | "italic" | "code" | "link";
export type Run = {text:string; open:string; close:string; mark?:Mark; url?:string};
export type Block = {
  start:number; end:number; kind:string; prefix:string; raw:string; runs:Run[];
};
export type Span = {from:number; to:number};
const plain=(text:string):Run=>({text,open:"",close:""});
const inline=/(\\.|\x60[^\x60]+\x60|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|\[[^\[\]]+\]\([^()\s]+\))/g;

export function validLink(value:string) {
  return value.length>0 && value.length<=2048 && !/[\s<>\\()\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(value) &&
    !value.startsWith("//") && (!/^[a-z][\w+.-]*:/i.test(value) || /^(https?:\/\/[^/]|mailto:.)/i.test(value));
}

function parseInline(body:string) {
  const runs:Run[]=[];
  let at=0;
  for(const match of body.matchAll(inline)){
    const raw=match[0], start=match.index!, end=start+raw.length;
    const first=raw[0]!;
    if(first==="\\" || (first==="_" && /\w/.test(body[start-1]??"")))continue;
    let token:Run;
    if(first==="["){
      const separator=raw.indexOf("](");
      const url=raw.slice(separator+2,-1);
      if(!validLink(url) || body[start-1]==="!")continue;
      token={open:"[",close:raw.slice(separator),text:raw.slice(1,separator),mark:"link",url};
    }else{
      const width=raw[1]===first?2:1;
      const text=raw.slice(width,-width);
      if(!text || text!==text.trim())continue;
      token={open:raw.slice(0,width),close:raw.slice(-width),text,mark:first==="\x60"?"code":width===2?"bold":"italic"};
    }
    if(start>at)runs.push(plain(body.slice(at,start)));
    runs.push(token);
    at=end;
  }
  if(at<body.length || !runs.length)runs.push(plain(body.slice(at)));
  return runs;
}

export function blocks(text:string):Block[] | null {
  const result:Block[]=[];
  let fence="", start=text.startsWith("\ufeff")?1:0;
  // Large or pathological input remains editable in bounded source mode.
  for(const match of text.slice(start).matchAll(/([^\r\n]*)(\r\n|\n|\r|$)/g)){
    const raw=match[1]!, end=start+raw.length;
    const marker=raw.match(/^ {0,3}(\x60{3,}|~{3,})/)?.[1];
    const front=!result.length && /^(---|\+\+\+)\s*$/.test(raw);
    if(fence || marker || front || raw.length>4096 ||
        /^(?: {4}|\t|>|<|!\[|\[.+\]:|[-=_*]{3,}\s*$|(?:[-+*]|\d+[.)])\s+\[[ xX]\]|.*\|)/.test(raw)){
      const last=result.at(-1);
      if(last?.kind==="source"){
        last.end=end;
      }else result.push({start,end,kind:"source",raw:"",prefix:"",runs:[]});
      if(fence){
        const close=raw.trim();
        if(fence==="---" || fence==="+++" ? close===fence || close==="..." :
          close.length>=fence.length && close.split("").every(char=>char===fence[0]))fence="";
      }else fence=marker??(front?raw.trim():"");
    }else{
      const prefix=/^(?:#{1,6}|[-+*]|\d{1,9}[.)])[ \t]+/.exec(raw)?.[0]??"";
      const kind=prefix.startsWith("#")?"h"+prefix.trim().length:/^\d/.test(prefix)?"number":prefix?"bullet":"paragraph";
      result.push({start,end,raw,kind,prefix,runs:parseInline(raw.slice(prefix.length))});
    }
    if(result.length>600)return null;
    start+=match[0].length;
    if(!match[2])break;
  }
  return result;
}

export function display(block:Block) { return block.runs.map(r=>r.text).join(""); }
export function patch(text:string, block:Block, raw:string) {
  return text.slice(0,block.start)+raw+text.slice(block.end);
}
export const lineEnding=(text:string)=>/\r\n|\n|\r/.exec(text)?.[0]??"\n";
const wrap=(run:Run,text:string)=>text?run.open+text+run.close:"";

// Preserve the original delimiter pair around every untouched run, including
// when a selection spans multiple formatted runs.
export function replaceSpan(block:Block,{from,to}:Span,insert:string) {
  let offset=0, written=false;
  return block.prefix+block.runs.map(run=>{
    const start=offset;
    offset+=run.text.length;
    // Replacing the start of a styled run belongs to that run. Inserting at
    // its edge leaves the delimiters in place, especially spaces after bold.
    if(offset<from || (offset===from && to>from) || start>to)return wrap(run,run.text);
    if(!written && from===to && (from===start || from===offset)){
      written=true;
      const original=wrap(run,run.text);
      return from===start?insert+original:original+insert;
    }
    const left=run.text.slice(0,Math.max(0,from-start));
    const right=run.text.slice(Math.max(0,to-start));
    const added=written?"":insert;
    written=true;
    return wrap(run,left+added+right);
  }).join("");
}

export function selectedRun(block:Block,{from,to}:Span) {
  let start=0;
  for(const run of block.runs){
    const end=start+run.text.length;
    if(from>=start && to<=end && (from<end || to>from))return {run,start};
    start=end;
  }
}

export function formatSpan(block:Block,span:Span,mark:Mark,url?:string) {
  const selected=selectedRun(block,span);
  if(!selected)return;
  const {run,start}=selected;
  const toggle=run.mark===mark && !url;
  if(run.mark && !toggle && (span.from!==start || span.to!==start+run.text.length))return;
  if(!toggle && (span.from===span.to || (mark==="link" && !validLink(url??""))))return;
  const pair={bold:"**",italic:"*",code:"\x60",link:"["}[mark];
  const value=run.text.slice(span.from-start,span.to-start);
  if(!toggle && (value.trim()!==value || value.includes(pair[0]!) || (mark==="link" && value.includes("]"))))return;
  return block.prefix+block.runs.map(item=>{
    if(item!==run)return wrap(item,item.text);
    if(toggle)return item.text;
    return wrap(run,item.text.slice(0,span.from-start))+pair+value+(mark==="link"?"]("+url+")":pair)+
      wrap(run,item.text.slice(span.to-start));
  }).join("");
}

export function delta(old:string,next:string,caret=old.length) {
  let from=0, to=old.length, end=next.length;
  while(from<caret && from<to && old[from]===next[from])from++;
  while(to>from && end>from && old[to-1]===next[end-1]){to--;end--;}
  return {from,to,insert:next.slice(from,end)};
}

// Textareas expose LF regardless of the file's EOL. Map only the edited
// interval back to source positions so mixed endings elsewhere survive.
export function fromTextarea(text:string,value:string) {
  const old=text.replace(/\r\n?/g,"\n");
  if(old===value)return text;
  const {from,to,insert}=delta(old,value);
  if(!text.includes("\r"))return value;
  let left=0,right=0;
  for(let i=0;i<to;i++){
    if(i===from)left=right;
    right+=text.startsWith("\r\n",right)?2:1;
  }
  if(from===to)left=right;
  const existing=text.slice(left,right).match(/\r\n|\n|\r/g)??[];
  const keep=existing.length===(insert.match(/\n/g)?.length??0);
  const eol=lineEnding(text);
  let index=0;
  return text.slice(0,left)+insert.replaceAll("\n",()=>keep?existing[index++]!:eol)+text.slice(right);
}

export function splitBlock(block:Block,span:Span,eol:string) {
  const left=replaceSpan(block,{from:span.from,to:display(block).length},"");
  const right=replaceSpan(block,{from:0,to:span.to},"").slice(block.prefix.length);
  const prefix=block.kind==="bullet"?block.prefix:block.kind==="number"?
    block.prefix.replace(/^\d+/,n=>String(Number(n)+1)):"";
  return left+eol+prefix+right;
}
