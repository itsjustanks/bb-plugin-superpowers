import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import type { DragMoveEvent, DndContextProps } from "@dnd-kit/core";
import { verticalListSortingStrategy } from "@dnd-kit/sortable";
import { toast } from "sonner";
import { useT } from "@/components/chat-context";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dropIntent, moveRoot, nestable, type RootPair } from "@/lib/thread-nesting";
import type { Chat } from "@/lib/model";
import { withFolderTargets } from "@/components/folder-drop";
import { useReorderDnd } from "./use-sortable";

type Review = RootPair & { childProject: string; parentProject: string };
type Drag = {from: string; to: string; dx: number; indent: boolean; keys: boolean};
const stay = () => null;

export function useThreadDrag({rows,bots,enabled,tree,list,order,reveal,folders,file,localPins}: {
  rows: readonly Chat[];
  bots: ReadonlyMap<string,unknown>;
  enabled: boolean;
  tree: boolean;
  localPins?: boolean;
  folders?: readonly string[];
  file?: (row:Chat, folderId:string) => void;
  list: RefObject<HTMLDivElement | null>;
  order: (a:string,b:string,place:"before"|"after")=>void;
  reveal: (id:string)=>void;
}) {
  const t = useT();
  const sdk = useSdk();
  const [review, setReview] = useState<Review>();
  const returnTo = useRef<string | null>(null);
  const [drag, setDrag] = useState<Drag>();
  const latest = useRef<Drag | undefined>(undefined);
  const choices = useMemo(()=>new Map(enabled ? rows.filter(r=>!bots.has(r.thread.id) &&
    (r.thread.isPinned || (tree && nestable(r.thread)))).map(r=>[r.thread.id,r]) : []),[enabled,rows,bots,tree]);
  const ids = useMemo(()=>[...choices.keys()],[choices]);
  const row = (id:string)=>choices.get(id)?.thread;
  const intent = (d:Drag)=>dropIntent(row(d.from),row(d.to),d.dx,d.indent,tree);
  const canOrder = (from:string,to:string)=>row(from)?.isPinned && row(to)?.isPinned &&
    (!localPins || row(from)?.projectId === row(to)?.projectId);
  const {dndContextProps:base} = useReorderDnd({
    axis:"vertical", requireRow:true, hasHandles:ids.length>0,
    onMove:(from,to,place)=>{ if (canOrder(from,to)) order(from,to,place); },
  });
  const reset = () => { latest.current=undefined; setDrag(undefined); };
  const keyboard = !!drag?.keys;
  useEffect(()=>{
    if (!keyboard || !tree) return;
    function key(e:KeyboardEvent) {
      const d=latest.current;
      if (!d?.keys || (e.key!=="ArrowRight" && e.key!=="ArrowLeft")) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current={...d,indent:e.key==="ArrowRight"};
      setDrag(latest.current);
    }
    window.addEventListener("keydown",key,true);
    return ()=>window.removeEventListener("keydown",key,true);
  },[keyboard, tree]);

  function destination(e:DragMoveEvent) {
    const prev=latest.current;
    if (!prev || prev.from!==e.active.id) return;
    // Keep horizontal intent independent of keyboard auto-scroll.
    const next={...prev,to:e.over ? String(e.over.id) : "",dx:prev.keys ? 0 : e.delta.x};
    latest.current=next;
    if (prev.to!==next.to || intent(prev)!==intent(next)) setDrag(next);
    return next;
  }
  const tracking=drag && intent(drag)==="nest";
  const target=tracking ? drag.to : undefined;
  const folder = drag && folders?.includes(drag.to) ? drag.to : undefined;
  const dnd: DndContextProps = {
    ...base, modifiers:tree ? [] : base.modifiers,
    collisionDetection: folders?.length && base.collisionDetection
      ? withFolderTargets(base.collisionDetection) : base.collisionDetection,
    onDragStart(e) {
      base.onDragStart?.(e);
      latest.current={from:String(e.active.id),to:"",dx:0,indent:false,keys:e.activatorEvent.type==="keydown"};
      setDrag(latest.current);
    },
    onDragCancel(e){ reset(); base.onDragCancel?.(e); },
    onDragMove:destination,onDragOver:destination,
    onDragEnd(e) {
      const prior=latest.current;
      const drop=destination(e);
      reset();
      if (!drop || document.hidden || !enabled) { base.onDragCancel?.(e); return; }
      if (drop.to.startsWith("custom:") || prior?.to.startsWith("custom:")) {
        base.onDragCancel?.(e);
        const source = choices.get(drop.from);
        if (source && !drop.keys && prior?.to === drop.to && folders?.includes(drop.to)) file?.(source,drop.to);
        return;
      }
      // A late horizontal drift on release must not convert a highlighted
      // nesting destination into a silent pin-order write.
      if (!drop.to || drop.from===drop.to ||
          (prior?.to===drop.to && intent(prior)==="order" && intent(drop)==="order")) {
        base.onDragEnd?.(e);
        return;
      }
      // Always release the sensor, including native click suppression. A
      // rejected / vanished target must never fall through to pin sorting.
      base.onDragCancel?.(e);
      if (!prior || prior.to!==drop.to || intent(prior)!=="nest" || intent(drop)!=="nest") return;
      const a=choices.get(drop.from)!, b=choices.get(drop.to)!;
      returnTo.current=a.thread.id;
      setReview({child:a.thread,parent:b.thread,childProject:a.project?.name ?? "",parentProject:b.project?.name ?? ""});
    },
  };
  function focus(id:string) {
    const area=list.current;
    const el=Array.from(area?.querySelectorAll<HTMLElement>("[data-chat-anchor]") ?? [])
      .find(r=>r.dataset.sidebarThreadId===id);
    (el ?? area)?.focus({preventScroll:true});
  }
  const pending=useRef(false);
  const valid=!!review && tree && enabled && nestable(review.child) && nestable(review.parent) &&
    [review.child,review.parent].every(s=>{
      const live=row(s.id);
      return !!live && nestable(live) && live.projectId===s.projectId && live.displayTitle===s.displayTitle;
    });
  async function confirm(pair:Review) {
    if (!valid || pending.current) return;
    pending.current=true;
    returnTo.current=pair.parent.id;
    setReview(undefined);
    try {
      await moveRoot(sdk.threads,pair);
      reveal(pair.parent.id);
      toast.success(t("nest.moved", {title:pair.parent.displayTitle}), {
        action:{label:t("toast.undo"), onClick:()=>void moveRoot(sdk.threads,pair,true)
          .catch(()=>toast.error(t("nest.failed")))},
      });
    } catch { toast.error(t("nest.failed")); }
    finally { pending.current=false; }
  }

  const dialog=review && <Dialog open onOpenChange={open=>{ if (!open) setReview(undefined); }}>
    <DialogContent className="sp-move-review" onCloseAutoFocus={e=>e.preventDefault()}
      onAfterCloseAutoFocus={()=>focus(returnTo.current ?? review.child.id)}>
      <DialogHeader>
        <DialogTitle>{t("nest.title")}</DialogTitle>
        <DialogDescription>{valid ? t("nest.note") : t("nest.changed")}</DialogDescription>
      </DialogHeader>
      <div className="sp-nest-tree">
        {([["parent",review.parent,review.parentProject],["child",review.child,review.childProject]] as const)
          .map(([kind,thread,project])=><div key={kind}><strong dir="auto">{thread.displayTitle}</strong>
            {project && <small dir="auto">{project}</small>}</div>)}
      </div>
      <DialogFooter>
        <button type="button" onClick={()=>setReview(undefined)}>{t("folders.cancel")}</button>
        <button type="button" disabled={!valid} onClick={()=>void confirm(review)}>{t("nest.submit")}</button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
  return {dnd, ids, choices, target, folder, source:tracking ? row(drag.from) : undefined, dialog, dragging:!!drag,
    strategy:drag && (tracking || !canOrder(drag.from,drag.to)) ? stay : verticalListSortingStrategy};
}
