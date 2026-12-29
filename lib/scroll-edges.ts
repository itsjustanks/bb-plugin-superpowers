// Passive edge markers only. Never scroll the parent or change layout.
// Each project scroller owns its observer, including the initially hidden rail.
export function scrollEdges(node:HTMLElement|null) {
  if(!node)return;
  const horizontal=node.classList.contains("sp-project-strip");
  function update(){
    if(!node)return;
    const offset=horizontal?Math.abs(node.scrollLeft):node.scrollTop;
    const extent=horizontal?node.scrollWidth-node.clientWidth:node.scrollHeight-node.clientHeight;
    node.toggleAttribute("data-sp-before",extent>1 && offset>1);
    node.toggleAttribute("data-sp-after",extent>1 && offset<extent-1);
  }
  const observer=typeof ResizeObserver==="undefined"?null:new ResizeObserver(update);
  observer?.observe(node);
  for(const child of node.children)observer?.observe(child);
  node.addEventListener("scroll",update,{passive:true});
  update();
  return ()=>{
    observer?.disconnect();
    node.removeEventListener("scroll",update);
    node.removeAttribute("data-sp-before");
    node.removeAttribute("data-sp-after");
  };
}
