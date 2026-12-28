import { useRef, useState } from "react";
import { UrlLink, useBbNavigate } from "@get-bb/plugin-sdk/app";
import { version } from "../package.json";
import { LayoutControls } from "./device-settings";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { Icon } from "./ui/icon";

export function ProjectSettings({ href, name }: { href?:string|null; name?:string }) {
  const nav = useBbNavigate();
  const [show, setShow] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const label = name ? "Project settings" : "View settings";
  function restore() {
    const button = opener.current;
    if (button?.isConnected && document.activeElement === document.body) button.focus({ preventScroll:true });
  }
  return <>
    <button type="button" ref={opener} title={label} aria-label={label} aria-haspopup="dialog"
      aria-expanded={show} className="sp-pr-gear" onClick={()=>setShow(true)}><Icon name="Settings"/></button>
    <Dialog open={show} onOpenChange={setShow}>
      <DialogContent className="sp-project-prefs" hideCloseButton
        onCloseAutoFocus={e=>{e.preventDefault();opener.current?.focus({preventScroll:true});}}
        onAfterCloseAutoFocus={restore}>
        <header>
          <div>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>Superpowers v{version} · This device</DialogDescription>
          </div>
          <button type="button" aria-label="Close settings" onClick={()=>setShow(false)}><Icon name="X"/></button>
        </header>
        <LayoutControls/>
        <div className="sp-pref-links">
          {href && <UrlLink href={href} onClick={()=>setShow(false)}>
            <Icon name="Folder"/><span>BB project settings<small>{name}</small></span><Icon name="ArrowUpRight"/>
          </UrlLink>}
          <button type="button" onClick={()=>{setShow(false);nav.experimental_toSettings();}}>
            <Icon name="SlidersHorizontal"/><span>Superpowers settings</span><Icon name="ArrowUpRight"/>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
