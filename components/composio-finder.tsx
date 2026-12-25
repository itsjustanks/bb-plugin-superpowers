import { useEffect, useId, useRef, useState } from "react";
import { searchArgs, searchLimit, searchTool, type ToolMatch } from "@/lib/mcp-apps/composio";

type Props = {
  connection: string;
  add?: (draft: string) => void | string;
  search: (query: string) => Promise<ToolMatch[]>;
};

function title({ name, toolkit }: ToolMatch) {
  const prefix = toolkit.toUpperCase().replaceAll("-", "_") + "_";
  const words = (name.startsWith(prefix) ? name.slice(prefix.length) : name).replaceAll("_", " ").toLowerCase();
  return words.slice(0, 1).toUpperCase() + words.slice(1);
}

// This is trusted host UI. No assistant-written fields, HTML, saved account
// details or other chat context are ever submitted as part of a search.
export function ComposioFinder({ connection, search, add }: Props) {
  const [query, change] = useState("");
  const [review, setReview] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [matches, setMatches] = useState<ToolMatch[] | null>(null);
  const [note, setNote] = useState("");
  const field = useId();
  const input = useRef<HTMLInputElement>(null);

  const reviewBox = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (review) reviewBox.current?.focus();
    else if (matches) status.current?.focus();
  }, [review, matches]);

  async function run() {
    if (pending.current || !review || review !== query.trim()) return;
    pending.current = true;
    setBusy(true);
    setNote("");
    try {
      const result = await search(review);
      setMatches(result);
      setReview("");
      setNote(result.length ? "" : "No matching tools. Try an app name and an action.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function copy(name: string) {
    try {
      await navigator.clipboard.writeText(name);
      setNote("Tool name copied.");
    } catch {
      setNote("Select the tool name to copy it.");
    }
  }

  return (
    <section className="sp-finder" aria-label={"Composio tools on " + connection}>
      <div className="sp-finder-title">
        <strong>Find a Composio tool</strong>
        <p><bdi>{connection}</bdi> · BB Gateway</p>
      </div>
      {review ? (
        <div ref={reviewBox} tabIndex={-1} className="sp-app-review" role="group" aria-label="Review tool search">
          <strong>Search once on <bdi>{connection}</bdi></strong>
          <blockquote><bdi>{review}</bdi></blockquote>
          <p>Composio will receive your search. No matching tool will run.</p>
          <details>
            <summary>Exact request</summary>
            <code>{searchTool}</code>
            <pre>{JSON.stringify(searchArgs(review), null, 2)}</pre>
          </details>
          <button type="button" disabled={busy} onClick={() => void run()}>
            {busy ? "Searching…" : "Run once"}
          </button>
          <button type="button" disabled={busy} onClick={() => {
            setReview("");
            setMatches(null);
            requestAnimationFrame(() => input.current?.focus());
          }}>Edit search</button>
        </div>
      ) : (
        <>
          <label htmlFor={field}>What would you like to do?</label>
          <input
            type="text"
            ref={input}
            id={field}
            placeholder="Find an email draft"
            autoComplete="off"
            maxLength={searchLimit}
            value={query}
            onChange={(event) => {
              change(event.target.value);
              setMatches(null);
              setNote("");
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.stopPropagation();
              if (query.trim() && !event.repeat) { setNote(""); setReview(query.trim()); }
            }}
          />
          <p>Use an app and action. Leave out names, addresses and private details.</p>
          <button type="button" disabled={!query.trim()} onClick={() => { setNote(""); setReview(query.trim()); }}>
            Review search
          </button>
          <div ref={status} className="sp-finder-status" tabIndex={-1} role="status">{note || (matches?.length ? "Matching tools" : "")}</div>
          {matches?.map((match) => (
            <details key={match.name}>
              <summary>
                <span>{title(match)}</span>
                <small data-active={match.connected === true || undefined}>
                  {match.toolkit && match.toolkit.replaceAll("_", " ") + " · "}
                  {match.connected === null ? "Status unknown" : match.connected ? "Connected" : "Not connected"}
                </small>
              </summary>
              <code>{match.name}</code>
              {!!match.required?.length && <p>Required fields include {match.required.join(", ")}.</p>}
              <div className="sp-app-option">
                {add && (
                  <button type="button" onClick={() => {
                    const outcome = add("Check " + match.name + " on the " + connection +
                      " Composio connection. Confirm the account and required inputs before acting.");
                    if (outcome) setNote(outcome);
                  }}>Add to draft</button>
                )}
                <button type="button" onClick={() => void copy(match.name)}>Copy name</button>
              </div>
            </details>
          ))}
        </>
      )}
    </section>
  );
}
