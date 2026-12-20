import { useEffect, useRef, useState } from "react";
import { useBbNavigate, useSdk } from "@get-bb/plugin-sdk/app";
import type { Addition, DraftOwner } from "@/lib/composer-action";
import { changeOutput, outputNotice, relativeFile } from "@/lib/output-pins";
import { Icon } from "./ui/icon";
import { ConnectionTabs } from "./user-mcp";
import { Input } from "./ui/input";

type File = { name: string; path: string };
type Results = { files: File[]; truncated: boolean; key: string };
type Source = "thread-storage" | "workspace";
const limit = 30;
export function safeFile(item: File) {
  // Both BB endpoints return relative paths. Never guess a machine path.
  return !!item.name && relativeFile(item.path);
}

export function ChatFiles({ owner, query, search, add, leave, current }: {
  owner: DraftOwner; query: string; search: (q: string) => void;
  add: (item: Addition) => void; leave: () => void; current: () => boolean;
}) {
  const { threadId, environmentId } = owner;
  const sdk = useSdk();
  const client = useRef(sdk);
  client.current = sdk;
  const navigate = useBbNavigate();
  const [source, setSource] = useState<Source>("thread-storage");
  const [notice, setNotice] = useState("");
  const [pinning, setPinning] = useState(false);
  const [attempt, retry] = useState(0);
  const [result, update] = useState<Results | null>(null);
  const [errorKey, error] = useState("");
  const term = query.trim();
  const key = JSON.stringify([threadId, environmentId, source, term, attempt]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setNotice("");
    const handle = setTimeout(async () => {
      // BB accepts an omitted query for browsing but rejects an empty string.
      const params = { ...(term && { query: term }), limit, includeFiles: true, includeDirectories: false, signal };
      try {
        const data = source === "workspace" && environmentId
          ? await client.current.environments.paths({ ...params, folders: "main", environmentId })
          : await client.current.threads.storagePaths({ ...params, threadId });
        if (signal.aborted) return;
        const files = data.paths.filter(item => item.kind === "file" && safeFile(item)).slice(0, limit);
        error("");
        update({ key, files, truncated: data.truncated || files.length < data.paths.length });
      } catch {
        if (!signal.aborted) error(key);
      }
    }, term ? 200 : 0);
    return () => { clearTimeout(handle); controller.abort(); };
  }, [key, source, threadId, environmentId, term]);

  function preview(path: string) {
    try {
      if (current() && navigate.experimental_openFilePreview({
        target: source === "workspace" && environmentId ? { kind: "workspace", environmentId, path }
          : { kind: "thread-storage", threadId, path },
        location: null,
      })) { leave(); return; }
    } catch { /* No file content or host paths in error messages. */ }
    setNotice("Preview unavailable here. You can still mention the file.");
  }

  const here = result?.key === key ? result : null;
  async function pin(path: string) {
    if (!current() || pinning || (source === "workspace" && !environmentId)) return;
    setPinning(true);
    const target = source === "workspace" ? { kind: source, environmentId: environmentId!, path } : { kind: source, path };
    const outcome = await changeOutput(sdk.threads, threadId, { kind: "pin", target });
    setPinning(false);
    if (current()) setNotice(outputNotice[outcome]);
  }
  return <>
    {environmentId && <ConnectionTabs labels={["This chat","Workspace"]} label="File source"
      selected={source === "workspace" ? "Workspace" : "This chat"}
      choose={v => setSource(v === "Workspace" ? "workspace" : "thread-storage")} />}
    <Input type="search" aria-label="Find files" placeholder="Find a file" maxLength={200}
      value={query} onChange={e => search(e.currentTarget.value)} />
    {notice && <p role="status">{notice}</p>}
    {errorKey === key ? <button type="button" onClick={() => retry(x => x + 1)}>Files unavailable · Try again</button> :
      !here ? <p role="status">Looking up files…</p> :
      <>
        {!here.files.length && <p>{term ? "No matching files." : "No files here yet."}</p>}
        {here.files.map(({ path, name }) =>
          <div key={path} className="sp-tool-pair">
            <button type="button" title={path} aria-label={"Preview " + path} onClick={() => preview(path)}>
              <svg viewBox="0 0 24 24" className="size-4" fill="none" aria-hidden="true"
                stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h7m-7 4h5" />
              </svg>
              <span>{name}{path !== name && <small>{path}</small>}</span>
            </button>
            <button type="button" disabled={pinning} title="Pin output" aria-label={"Pin output " + path}
              onClick={() => void pin(path)}><Icon name="Pin" className="size-4" /></button>
            <button type="button" aria-label={"Mention " + path}
              onClick={() => add({kind:"path", path, source, entryKind:"file", label:name})}>Mention</button>
          </div>)}
        {here.truncated && <p>Showing a selection. Narrow your search to find other files.</p>}
      </>}
  </>;
}
