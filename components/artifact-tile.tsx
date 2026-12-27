import type { Artefact, CatalogueChat } from "@/lib/artefacts";
import { Icon } from "./ui/icon";

export type Entry = { chat: CatalogueChat; item: Artefact; project: string };
export type Filter = "all" | "pinned" | "page" | "file" | "message";

export function filePath(item: Artefact) {
  if (item.kind === "page") return item.path;
  return item.pin.target.kind === "message" ? "" : item.pin.target.path;
}

export function category(item: Artefact) {
  return item.kind === "page" ? "page" : item.pin.target.kind === "message" ? "message" : "file";
}

export function matchesFilter(item: Artefact, filter: Filter) {
  return filter === "all" || (filter === "pinned" ? !!item.pin : category(item) === filter);
}

// A type illustration, never an embedded preview. No page script, link,
// file thumbnail or chat content needs to load to draw the library.
function Glyph({ kind }: { kind: ReturnType<typeof category> }) {
  return <svg className="sp-art-glyph" aria-hidden="true" viewBox="0 0 36 36" fill="none"
    stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
    {kind === "page" ? <>
      <rect x="4.5" y="6.5" width="27" height="23" rx="4" fill="currentColor" fillOpacity=".07"/>
      <path d="M5 13h26M9 10h.1m3 0h.1M10 24v-4m5 4v-7m5 7v-5m5 5v-8"/>
    </> : kind === "file" ? <>
      <path d="M9 4h12l7 7v18a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z" fill="currentColor" fillOpacity=".08"/>
      <path d="M20 4v6a2 2 0 0 0 2 2h6M12 17h11m-11 4h11m-11 4h6"/>
    </> : <>
      <path d="M5 11a5 5 0 0 1 5-5h16a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H16l-7 5v-5a5 5 0 0 1-4-5Z" fill="currentColor" fillOpacity=".08"/>
      <path d="M11 14h14m-14 5h9"/>
    </>}
  </svg>;
}

export function Tile({row, open, source}: {
  row: Entry;
  open: (entry: Entry, button: HTMLButtonElement) => void;
  source?: () => void;
}) {
  const {item,chat,project} = row;
  const kind = category(item);
  const path = filePath(item);
  const type = kind === "page" ? "Page" : kind === "message" ? "Message" : "File";
  const ext = kind === "file" && path.match(/\.([a-z0-9]{1,6})$/i)?.[1]?.toUpperCase();
  const where = item.kind === "page" ? "Thread Pages" : item.pin.target.kind === "message"
    ? (item.pin.target.role === "assistant" ? "Reply" : "Request") + " #" + item.pin.target.seq
    : item.pin.target.kind === "workspace" ? "Workspace" : "Thread storage";
  const label = item.pin ? "Pinned " + type.toLowerCase() : type;
  return <li data-type={kind}>
    <button type="button" className="sp-art-open" onClick={event=>open(row,event.currentTarget)}
      aria-label={item.title+" · "+label+" · "+chat.displayTitle} title={path || item.title}>
      <span className="sp-art-icon"><Glyph kind={kind}/></span>
      <span className="sp-art-label">
        <small>{ext || type}{item.pin && <Icon name="Pin" aria-hidden="true"/>}</small>
        <strong>{item.title}</strong>
        <span>{source ? project : where}</span>
      </span>
    </button>
    {source && <button type="button" className="sp-art-source" aria-label={"Open chat · "+chat.displayTitle}
      title={chat.displayTitle} onClick={source}>
      <span>{chat.displayTitle}</span><Icon name="ArrowUpRight"/></button>}
  </li>;
}
