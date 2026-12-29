import { scrollEdges } from "@/lib/scroll-edges";
import { useCallback, useId, useRef } from "react";
import { ProjectJump, projectTabs, type ProjectSection } from "./project-home";
import { Icon, Sparkles } from "./ui/icon";

const icons:Record<Exclude<ProjectSection,"storage">,string>={
  overview:"Layers",chats:"MessageSquare",tasks:"Check",context:"FileText",knowledge:"book",
  memory:"Brain",skills:"Sparkles",files:"Folder",artifacts:"Archive",connections:"Globe",
};

// The browser's top layer keeps the shortcuts inside BB's usable viewport
// without reserving a permanent column over the chat or its composer.
export function ProjectRail({go,orchestrator,waiting}:{
  go:(tab:ProjectSection,opener?:HTMLElement|null)=>void;orchestrator?:{label:string;open:()=>void};waiting:number;
}) {
  const id=useId();
  const trigger=useRef<HTMLButtonElement>(null);
  const rail=useRef<HTMLElement>(null);
  const attach=useCallback((node:HTMLElement|null)=>{
    rail.current=node;
    return scrollEdges(node);
  },[]);
  if(typeof HTMLElement==="undefined" || !HTMLElement.prototype.showPopover)
    return <ProjectJump go={go} orchestrator={orchestrator}/>;
  return <>
    <button type="button" ref={trigger} popoverTarget={id} className="sp-rail-toggle" aria-label="Project shortcuts"
      title="Project shortcuts" onClick={e=>{
        const b=e.currentTarget.getBoundingClientRect();
        const style=rail.current?.style;
        style?.setProperty("--sp-rail-right",Math.max(8,window.innerWidth-b.right)+"px");
        style?.setProperty("--sp-rail-top",Math.max(8,b.bottom+4)+"px");
      }}><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
        {[2,11].flatMap(x=>[2,11].map(y=><rect key={x+"-"+y} x={x} y={y} width="6.5" height="6.5" rx="1.6"/>))}
      </svg></button>
    <nav popover="auto" id={id} ref={attach} className="sp-project-rail" aria-label="Project shortcuts">
      {orchestrator && <button type="button" onClick={()=>{rail.current?.hidePopover();orchestrator.open();}}>
        <Icon name="ArrowUpRight"/><span>{orchestrator.label}</span></button>}
      {projectTabs.map(([section,title])=><button type="button" key={section} onClick={()=>{
        rail.current?.hidePopover();go(section,trigger.current);
      }}>
        {section==="skills" ? <Sparkles/> : section==="knowledge" ?
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
            <path d="M10 5C7 3 5 3 2 3v13c3 0 5 0 8 2 3-2 5-2 8-2V3c-3 0-5 0-8 2v13"/>
          </svg> : <Icon name={icons[section]}/>}<span>{title}</span>
        {section==="overview" && waiting>0 && <small aria-label={waiting+" needs you"}>{waiting}</small>}
      </button>)}
    </nav>
  </>;
}
