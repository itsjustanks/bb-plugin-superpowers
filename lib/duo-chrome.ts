// BB exposes panel visibility but no sidebar resize command. Borrow only
// layout properties on a verified, single-pane shell while both sides are
// visible. Leave BB's width tokens, preferences and toggle state alone.
type Undo=()=>void;
function style(node:HTMLElement,values:Record<string,string>):Undo {
  const applied=Object.entries(values).map(([key,value])=>{
    const was=node.style.getPropertyValue(key);
    const priority=node.style.getPropertyPriority(key);
    node.style.setProperty(key,value);
    return {key,was,priority,current:node.style.getPropertyValue(key)};
  });
  return ()=>{
    for(const {key,was,priority,current} of applied)
      if(node.style.getPropertyValue(key)===current) node.style.setProperty(key,was,priority);
  };
}

// Leave the original control, accessible name, usage colour and click
// handler intact. Never shrink an unknown button or a running operation.
export function compactUsage(header:Element) {
  let restore:Undo|undefined;
  function sync() {
    restore?.();
    restore=undefined;
    const buttons=header.querySelectorAll<HTMLButtonElement>(
      '[data-thread-header-workflow-actions] [data-bb-plugin="auto-compact-guarded"] button[aria-label="Compact this thread now"]');
    const button=buttons[0];
    const percent=button?.lastElementChild;
    if(buttons.length!==1 || !button || button.disabled || button.children.length!==2 ||
      !button.firstElementChild?.matches("svg") || !(percent instanceof HTMLSpanElement) ||
      !/^\d{1,3}%$/.test(percent.textContent??"") || button.textContent?.trim()!=="Compact"+percent.textContent)return;
    const restoreText=style(percent,{"font-size":".75rem"});
    const restoreButton=style(button,{"font-size":"0px","padding-inline":".375rem",gap:".25rem",
      "min-height":"44px","min-width":"44px",border:"0px",background:"transparent"});
    restore=()=>{restoreButton();restoreText();};
  }
  const watch=new MutationObserver(sync);
  watch.observe(header,{subtree:true,childList:true,characterData:true,attributeFilter:["disabled","aria-label"]});
  sync();
  return ()=>{watch.disconnect();restore?.();};
}

const hidden='[hidden],[inert],[aria-hidden="true"]';
export function watchSidebar(marker:HTMLElement,show:(panel:HTMLElement|null)=>void) {
  const shell=marker.closest("[data-app-shell]");
  const timeline=marker.closest<HTMLElement>('[data-panel-id="thread-detail-timeline-panel"]');
  const group=timeline?.parentElement;
  const sidebar=shell?.querySelector<HTMLElement>(':scope > [data-variant="sidebar"][data-side="left"]');
  const panel=sidebar?.querySelector<HTMLElement>(':scope > [data-sidebar="panel"]');
  const gap=sidebar?.querySelector<HTMLElement>(':scope > [data-sidebar="gap"]');
  const body=panel?.querySelector<HTMLElement>(':scope > [data-sidebar="sidebar"]');
  if(!shell || !timeline || !group?.matches("[data-panel-group]") || !sidebar || !panel || !gap || !body ||
    shell.querySelectorAll('[data-panel-id="thread-detail-timeline-panel"]').length!==1 ||
    !body.querySelector('[data-bb-plugin="superpowers"] .superpowers') || body.closest(hidden) ||
    panel.style.width || gap.style.width || body.style.width || body.style.visibility)return;
  let release:Undo|undefined;
  let frame=0;
  function queue() {
    if(!frame)frame=requestAnimationFrame(refresh);
  }
  const refresh=()=>{
    frame=0;
    const right=group.querySelector<HTMLElement>(':scope > [data-panel-id="thread-detail-secondary-panel"]');
    const fullWidth=parseFloat(gap.style.getPropertyValue("--sidebar-width"));
    const paneWidth=timeline.getBoundingClientRect().width;
    // Estimate available conversation space with the original sidebar,
    // otherwise widening the conversation would immediately undo the rail.
    const gridWidth=group.getBoundingClientRect().width;
    const normal=paneWidth*(1-(fullWidth-gap.getBoundingClientRect().width)/gridWidth);
    const tight=right && !right.closest(hidden) && !timeline.closest(hidden) &&
      !panel.closest(hidden) && sidebar.dataset.state==="expanded" &&
      shell.querySelectorAll('[data-panel-id="thread-detail-timeline-panel"]').length===1 &&
      timeline.querySelectorAll("[data-split-pane-id]").length===1 &&
      fullWidth>=180 && gap.clientWidth>0 && paneWidth>0 && right.clientWidth>0 &&
      normal<Math.max(360,22.5*parseFloat(getComputedStyle(document.documentElement).fontSize));
    if(!tight) {
      if(release){release();release=undefined;show(null);}
      return;
    }
    if(release || body.contains(document.activeElement))return;
    const undo=[
      style(body,{visibility:"hidden",width:fullWidth+"px"}),
      style(gap,{width:"56px"}),style(panel,{width:"56px"}),
    ];
    body.inert=true;
    release=()=>{body.inert=false;undo.forEach(fn=>fn());};
    show(panel);
  };
  const sizes=new ResizeObserver(queue);
  for(const el of [timeline,group,gap])sizes.observe(el);
  const changes=new MutationObserver(queue);
  changes.observe(sidebar,{attributeFilter:["data-state","data-collapsible"]});
  changes.observe(group,{childList:true});
  changes.observe(timeline,{childList:true,attributeFilter:["hidden","inert","aria-hidden"]});
  body.addEventListener("focusout",queue);
  queue();
  return ()=>{
    sizes.disconnect();changes.disconnect();body.removeEventListener("focusout",queue);
    cancelAnimationFrame(frame);release?.();
  };
}

// A persistent sidebar is part of BB's workspace. The phone drawer floats
// over it and must never reserve a strip of space when folded.
export function watchProjectInset(marker:HTMLElement, place:(width:number)=>void) {
  const shell=marker.closest("[data-app-shell]");
  if(!shell || typeof ResizeObserver==="undefined")return;
  const query=window.matchMedia("(pointer: coarse) and (min-width: 768px)");
  const selector=':scope > [data-variant="sidebar"][data-side="left"]';
  const resize=new ResizeObserver(measure);
  const changes=new MutationObserver(bind);
  function measure(){
    const left=shell?.querySelector<HTMLElement>(selector);
    const gap=left?.querySelector<HTMLElement>(':scope > [data-sidebar="gap"]');
    const panel=left?.querySelector<HTMLElement>(':scope > [data-sidebar="panel"]');
    if(!query.matches || !gap || !panel || left?.dataset.state!=="expanded" || panel.closest(hidden))
      return place(0);
    const {width,right}=gap.getBoundingClientRect();
    // Respect BB's actual gap, including a rail and the user's own resize.
    place(width>0 && right>0 && right<window.innerWidth && panel.clientWidth>0 ? right : 0);
  }
  function bind(){
    resize.disconnect();
    changes.disconnect();
    if(!shell)return;
    changes.observe(shell,{childList:true});
    const left=shell.querySelector(selector);
    if(left){
      changes.observe(left,{childList:true,attributeFilter:["data-state","data-collapsible","hidden","inert"]});
      for(const node of left.querySelectorAll(':scope > [data-sidebar="gap"],:scope > [data-sidebar="panel"]'))
        resize.observe(node);
    }
    measure();
  }
  bind();
  window.addEventListener("resize",measure);
  query.addEventListener("change",measure);
  return ()=>{resize.disconnect();changes.disconnect();window.removeEventListener("resize",measure);query.removeEventListener("change",measure);};
}
