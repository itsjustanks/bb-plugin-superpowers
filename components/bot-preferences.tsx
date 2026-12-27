import { useEffect, useId, useRef, useState } from "react";
import type { PluginPendingInteractionProps } from "@get-bb/plugin-sdk/app";
import { fields, preferencePayload } from "@/lib/bot-preferences";
import { Icon } from "./ui/icon";
import "./bot-preferences.css";

export function BotPreferences(props:PluginPendingInteractionProps) {
  return <Preferences key={props.interaction.id} {...props}/>;
}

function Preferences({interaction,submit,cancel}:PluginPendingInteractionProps) {
  const form=preferencePayload.safeParse(interaction.payload);
  const prefix=useId();
  const sent=useRef(false);
  const [busy,setBusy]=useState(false);
  const [expired,expire]=useState(false);
  const [answers,set]=useState<number[]>([]);
  const expires=interaction.expiresAt;
  const pending=form.success && !expired && (expires==null || Date.now()<expires);
  const answered=answers.filter(Number.isInteger).length;
  useEffect(()=>{
    if (expires==null) return;
    const timer=setTimeout(()=>expire(true),Math.max(0,expires-Date.now()));
    return ()=>clearTimeout(timer);
  },[expires]);
  async function finish(send:boolean) {
    if (sent.current) return;
    if (send && (!pending || !form.success || answered!==form.data.questions.length ||
      (expires!=null && Date.now()>=expires))) return;
    sent.current=true;
    setBusy(true);
    try {
      if (send && form.success) await submit({id:form.data.id,indices:answers});
      else await cancel();
    } catch { sent.current=false; setBusy(false); }
  }
  return <section aria-label="Task preferences" className="sp-pref">
    <div className="sp-pref-choices">
    {form.success && pending ? <>
      <header>
        <strong dir="auto">{form.data.subject}</strong>
        <small aria-live="polite">{answered} of {form.data.questions.length}</small>
      </header>
      {form.data.questions.map(({field,options},qi)=><fieldset key={field} disabled={busy}>
        <legend>{fields[field]}</legend>
        <div>{options.map((label,index)=><label key={index}>
          <input type="radio" name={prefix+field} checked={answers[qi]===index}
            onChange={()=>set(prev=>{const next=prev.slice(); next[qi]=index; return next;})}/>
          <bdi>{label}</bdi>
        </label>)}</div>
      </fieldset>)}
      </> : <p role="alert">{expired ? "This request expired." : "These choices are unavailable."}</p>}
    </div>
    {pending && <p>Preferences only. No actions authorized.</p>}
    <footer>
      <button type="button" disabled={busy} onClick={()=>void finish(false)}>{pending?"Skip":"Dismiss"}</button>
      {pending && form.success && <button type="button" disabled={busy || answered!==form.data.questions.length}
        onClick={()=>void finish(true)}>Send answers <Icon name="ArrowUpRight"/></button>}
    </footer>
  </section>;
}
