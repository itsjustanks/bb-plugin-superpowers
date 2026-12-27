import type { PluginSidebarThread, useSdk } from "@get-bb/plugin-sdk/app";
import { readOutputs, relativeFile, type OutputPin } from "./output-pins";

export type CatalogueChat = Pick<PluginSidebarThread, "id" | "displayTitle" | "projectId" | "environment" | "latestAttentionAt" |
  "host" | "status" | "parentThreadId" | "originKind" | "sourceThreadId" | "isArchived">;
export type Artefact =
  | { kind: "page"; title: string; path: string; key: string; pin?:OutputPin }
  | { kind: "pin"; title: string; pin: OutputPin; key: string };
export type Shelf = { items: Artefact[]; partial: boolean; truncated: boolean; pinsOnly?: boolean };
export const SHELF_BATCH = 16;
export const PAGE_LIMIT = 80;
export const THREAD_PAGES = "https://getbb.app/marketplace/thread-pages";

// BB has no storage root for a chat without an environment. Thread Pages
// serves active roots and existing archived documents. A child can still
// have independent output pins even when it cannot host a page.
export function canHavePage(chat: CatalogueChat) {
  return !!chat.environment?.id && (chat.isArchived ||
    (!chat.parentThreadId && !(chat.originKind === "fork" && chat.sourceThreadId)));
}

// Thread Pages owns the shell, permissions, sandbox, file resolution and forms.
// A page is a deliberately named document. Test reports, uploads, partials,
// HTML previews and private files elsewhere in thread storage stay out.
export function pagePath(path: string) {
  return path === "index.html" || (path.length <= 240 &&
    /^(?:artefacts|artifacts|pages)\/[\p{L}\p{N}][\p{L}\p{N} ._-]*\.html?$/u.test(path) &&
    relativeFile(path));
}

export function pageUrl(threadId: string, path: string) {
  if (!/^thr_[a-zA-Z0-9_-]{1,128}$/.test(threadId) || !pagePath(path)) return null;
  const query = new URLSearchParams({session:threadId});
  if (path !== "index.html") query.set("path",path);
  return "/api/v1/plugins/thread-pages/http/page?" + query.toString();
}

export function pageName(path: string) {
  if (path === "index.html") return "Thread page";
  const label = path.split("/").at(-1)!.replace(/\.html?$/,"").replace(/[-_ ]+/g," ").trim();
  return label.charAt(0).toLocaleUpperCase() + label.slice(1);
}

export function catalogue(pages: string[], pins: OutputPin[]): Artefact[] {
  const documents = new Set(pages.filter(pagePath));
  const seen = new Set<string>();
  const output: Artefact[] = [];
  for (const pin of pins) {
    const target = pin.target;
    if (target.kind === "thread-storage" && documents.has(target.path)) {
      if (!seen.has(target.path)) output.push({
        kind:"page", pin, path:target.path, title:pin.label || pageName(target.path), key:"page:"+target.path,
      });
      seen.add(target.path);
    } else {
      const title = pin.label || (target.kind === "message"
        ? (target.role === "assistant" ? "Reply" : "Request") + " #" + target.seq
        : target.path.split("/").at(-1)!);
      output.push({kind:"pin",key:pin.key,pin,title});
    }
  }
  for (const path of [...documents].sort((a,b) =>
    Number(b === "index.html") - Number(a === "index.html") || a.localeCompare(b))) {
    if (!seen.has(path)) output.push({kind:"page",path,title:pageName(path),key:"page:"+path});
  }
  return output;
}

// Run in the signed-in BB client. No server-wide access, file reads,
// transcript scans, persisted index, page initialisation or agent calls.
type ThreadReads = Pick<ReturnType<typeof useSdk>["threads"], "getPluginMetadata" | "storagePaths">;
export async function readShelf(threads: ThreadReads, threadId: string, signal: AbortSignal,
  known?:OutputPin[], includePages = true): Promise<Shelf> {
  let partial = false, truncated = false;
  const paths: string[] = [];
  let pins: OutputPin[] = known ?? [];
  try {
    if (!known) pins = readOutputs(await threads.getPluginMetadata({threadId,signal}));
  } catch { partial = true; }
  if (!signal.aborted && includePages) {
    try {
      async function collect(query:string,limit:number) {
        const data=await threads.storagePaths({threadId,query,limit,includeFiles:true,includeDirectories:false,signal});
        for (const entry of data.paths.slice(0,limit)) {
          if (entry.kind === "file" && entry.name === entry.path.split("/").at(-1) && pagePath(entry.path))
            paths.push(entry.path);
        }
        return data.truncated;
      }
      truncated = await collect(".htm",PAGE_LIMIT);
      // A large coverage folder can fill the general results. Try only the
      // documented page locations, sequentially, on a truncated response.
      if (truncated) for (const query of ["artifacts/","index.html","pages/","artefacts/"]) {
        if (signal.aborted) break;
        await collect(query,24);
      }
    } catch { partial = true; }
  }
  return {items:catalogue(paths,pins),partial,truncated};
}

export const pageRequest = "Make a reusable Thread Pages artifact for this chat. Run bb pages init and follow bb pages guide. " +
  "If init says SKIP, stop and tell me. Save a new, clearly named HTML document under artifacts/ in this chat’s page root. " +
  "Keep existing pages intact. Do not create or install a plugin, publish externally or change grants. " +
  "Tell me the document name so I can open it in BB’s Artifacts tab.";
