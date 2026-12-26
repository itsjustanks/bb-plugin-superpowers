import { useEffect, useId, useRef, useState } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import { MAIL_CONTROL, type MailAction, type MailState } from "@/lib/agent-mail-contract";
import { Icon } from "./ui/icon";

type Review = {action:"link" | "create" | "disconnect"; address:string};
const actions = {link:"Connect inbox",create:"Create address",disconnect:"Disconnect email"};
const labels = {link:"Connect an existing address",create:"Create a new address"};

export function BotMail({threadId}: {threadId:string}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <section className="sp-bot-mail" aria-label="Bot email">
    <button type="button" className="sp-mail-toggle" aria-expanded={open} aria-controls={id}
      onClick={() => setOpen(!open)}>
      <Icon name="Mail" className="size-4 shrink-0" />
      <span>Bot email<small>One AgentMail inbox for this bot</small></span>
      <Icon name={open?"ChevronDown":"ChevronRight"} className="size-4 shrink-0" />
    </button>
    <div hidden={!open} id={id}>{open && <Connection key={threadId} threadId={threadId} />}</div>
  </section>;
}

function Connection({threadId}: {threadId:string}) {
  const navigate = useBbNavigate();
  const [state, setState] = useState<MailState|null>(null);
  const [mode, setMode] = useState<keyof typeof labels>("link");
  const [value, setValue] = useState("");
  const [review, setReview] = useState<Review|null>(null);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [notice, announce] = useState("");
  const request = useRef<AbortController|null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const address = value.trim().toLowerCase() + (mode === "create" ? "@agentmail.to" : "");
  const valid = mode === "create" ? /^[a-z0-9][a-z0-9_-]{1,62}[a-z0-9]$/i.test(value.trim()) :
    /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(address);
  async function run(action:MailAction) {
    if (request.current || (action!=="view" && (!state || state.threadId!==threadId))) return;
    const controller = new AbortController();
    request.current = controller;
    const {signal} = controller;
    setBusy(true);
    announce("");
    fail("");
    try {
      const response = await fetch("/api/v1/plugins/superpowers/http"+MAIL_CONTROL, {
        signal, method:"POST", cache:"no-store", credentials:"same-origin", redirect:"error",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({threadId,action,...(action!=="view" && {revision:state?.revision,connection:state?.connection}),
          ...((action==="link"||action==="create") && {address:review?.address})}),
      });
      if (signal.aborted) return;
      if (!response.ok) {
        if (response.status===403) throw Error("owner");
        if (response.status===409) throw Error("changed");
        throw Error();
      }
      const result: MailState = await response.json();
      if (signal.aborted) return;
      if (result?.threadId!==threadId || typeof result.configured!=="boolean" ||
        (action==="check" && (!Array.isArray(result.messages) || result.connection!==state?.connection))) throw Error();
      setState(result);
      setValue("");
      if (action==="link" || action==="create" || action==="recover") announce("Inbox connected. BB offers the mail tool when this bot next starts a session.");
      if (action==="disconnect") announce("Disconnected. The mailbox remains in AgentMail.");
    } catch (e) {
      if (signal.aborted) return;
      setState(null);
      fail(action==="create" || action==="recover" ? "Couldn’t confirm creation. Check AgentMail and refresh to verify the existing address." :
        e instanceof Error && e.message==="owner" ? "Only the BB owner can manage email for an enabled, pinned bot." :
        e instanceof Error && e.message==="changed" ? "This connection changed or the address is already linked. Refresh to check." :
        "Couldn’t verify bot mail. Check the primary address and AgentMail key permissions.");
    } finally {
      if (request.current===controller) {
        request.current=null;
        setReview(null);
        setBusy(false);
      }
    }
  }
  useEffect(()=>{
    void run("view");
    return ()=>{request.current?.abort();request.current=null;};
  },[threadId]);
  useEffect(()=>{if(review) heading.current?.focus();},[review]);
  return <div className="sp-mail-content" aria-busy={busy}>
    {error && <div role="alert">{error} <button type="button" onClick={()=>void run("view")}>Refresh</button></div>}
    {notice && <div role="status">{notice}</div>}
    {busy && <div role="status">Checking connection…</div>}
    {state && <fieldset disabled={busy}>
      {review ? <>
        <h3 ref={heading} tabIndex={-1}>{state.pending ? "Forget pending address" : actions[review.action]}?</h3>
        <strong>{review.address}</strong>
        <p>{state.pending ? "Check AgentMail before continuing. A real inbox may exist and will stay there." : review.action==="disconnect" ? "Remove this bot’s access. The address and messages stay in AgentMail." :
          "Allow this bot to read recent senders, subjects and short previews on request. No outgoing mail."}</p>
        {review.action==="create" && <p>Creates a real inbox on your AgentMail account. Your plan limits and charges apply.</p>}
        <div className="sp-inbox-controls">
          <button type="button" onClick={()=>setReview(null)}>Back</button>
          <button type="button" className="sp-mail-primary" onClick={()=>void run(review.action)}>{state.pending ? "Forget address" : actions[review.action]}</button>
        </div>
      </> : <>
        {!state.configured && <>
          <p>Add an AgentMail API key in Superpowers settings. Use inbox read and message read. Creating addresses also needs inbox create.</p>
          <div className="sp-inbox-controls">
            <button type="button" onClick={()=>navigate.experimental_toSettings()}>Open plugin settings</button>
            <button type="button" onClick={()=>void run("view")}>Check again</button>
          </div>
        </>}
        {state.address && state.pending ? <>
          <strong>{state.address}</strong>
          <p>Creation unconfirmed. Verify this address in AgentMail without creating another inbox.</p>
          <div className="sp-inbox-controls">
            <button type="button" className="sp-mail-primary" disabled={!state.configured}
              onClick={()=>void run("recover")}>Verify address</button>
            <button type="button" onClick={()=>setReview({action:"disconnect",address:state.address!})}>Forget address</button>
          </div>
        </> : state.address ? <>
          <strong>{state.address}</strong>
          <p>Ask this bot to check mail or see up to five recent previews here. Email never starts a turn.</p>
          <div className="sp-inbox-controls">
            <button className="sp-mail-primary" type="button" disabled={!state.configured}
              onClick={()=>void run("check")}>Check mail</button>
            <button type="button" onClick={()=>setReview({action:"disconnect",address:state.address!})}>Disconnect email</button>
          </div>
          {state.messages && (state.messages.length ? <ol aria-label="Recent email">
            {state.messages.map((message,i)=><li key={i}>
              <strong>{message.subject || "No subject"}</strong>
              <small>{message.from} · {new Date(message.time).toLocaleDateString()}</small>
              <span>{message.preview}</span>
            </li>)}
          </ol> : <p>No inbound mail in the latest 25 messages.</p>)}
        </> : state.configured && <>
          <label>{mode==="link"?"Primary email address":"New address at agentmail.to"}
            <input type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="email"
              placeholder={mode==="link"?"bot@example.com":"studio-updates"} maxLength={mode==="create"?64:254}
              onKeyDown={e=>{if(e.key==="Enter") e.preventDefault();}} value={value}
              onChange={e=>setValue(e.currentTarget.value)} />
          </label>
          <div className="sp-inbox-controls">
            <button type="button" className="sp-mail-primary" disabled={!valid}
              onClick={()=>setReview({action:mode,address})}>Review</button>
            <button type="button" onClick={()=>{ setValue(""); setMode(mode==="link"?"create":"link"); }}>
              {labels[mode==="link"?"create":"link"]}
            </button>
          </div>
        </>}
      </>}
    </fieldset>}
  </div>;
}
