import { useMemo, useState } from "react";
import type { ExperimentalCodeFenceRendererProps } from "@get-bb/plugin-sdk/app";
import { z } from "zod";
import { Icon } from "./ui/icon";

// A fallback for text-only connectors. Superpowers never treats a string in
// the summary as markup, a link, an instruction or a tool name.
const label = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/u.test(s));
const summary = z
  .object({
    title: label(140),
    items: z
      .array(
        z
          .object({
            title: label(200),
            subtitle: label(160).optional(),
            status: label(42).optional(),
            detail: label(2000).optional(),
          })
          .strict()
      )
      .max(50),
  })
  .strict();
type Summary = z.infer<typeof summary>;

function parseSummary(code: string) {
  if (code.length > 65536) return null;
  try {
    const value = summary.safeParse(JSON.parse(code));
    return value.success ? value.data : null;
  } catch {
    return null;
  }
}

const batch = 5;
function Results({ data }: { data: Summary }) {
  const [query, search] = useState("");
  const [limit, more] = useState(batch);
  const [expanded, toggle] = useState<number | null>(null);
  function filter(next: string) {
    search(next);
    more(batch);
    toggle(null);
  }
  const term = query.trim().toLocaleLowerCase();
  const matches = data.items
    .map((item, index) => ({ item, index }))
    .filter(
      ({ item }) => !term || Object.values(item).some((value) => value?.toLocaleLowerCase().includes(term))
    );
  return (
    <section className="sp-mcp-results" aria-label={data.title}>
      <div className="sp-results-heading">
        <div>
          <small>Chat summary</small>
          <strong>{data.title}</strong>
        </div>
        <span aria-live="polite">
          {term ? matches.length + " / " : ""}
          {data.items.length}
        </span>
      </div>
      {data.items.length > 1 && (
        <label className="sp-result-search">
          <Icon name="Search" className="size-4" />
          <input
            type="search"
            aria-label="Filter results"
            placeholder="Filter results"
            value={query}
            maxLength={160}
            onChange={(e) => filter(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.preventDefault();
                e.stopPropagation();
                filter("");
              }
            }}
          />
        </label>
      )}
      {!matches.length && <p role="status">{term ? "No matching results." : "No results in this summary."}</p>}
      <ul>
        {matches.slice(0, limit).map(({ item, index }) => {
          const open = expanded === index;
          const row = (
            <>
              <span>
                <strong>{item.title}</strong>
                {item.subtitle && <small>{item.subtitle}</small>}
              </span>
              {item.status && <em>{item.status}</em>}
            </>
          );
          return (
            <li key={index}>
              {item.detail ? (
                <button type="button" aria-expanded={open} onClick={() => toggle(open ? null : index)}>
                  {row}
                  <Icon name="ChevronDown" className="size-4" />
                </button>
              ) : (
                <div>{row}</div>
              )}
              {open && <p>{item.detail}</p>}
            </li>
          );
        })}
      </ul>
      {limit < matches.length && (
        <button className="sp-more-results" type="button" onClick={() => more((n) => n + batch)}>
          Show {Math.min(batch, matches.length - limit)} more
        </button>
      )}
    </section>
  );
}

export function ResultFence({
  status,
  code,
  language,
  message,
  index,
  Original,
}: ExperimentalCodeFenceRendererProps) {
  const data = useMemo(
    () => (status === "closed" && language === "mcp-result" ? parseSummary(code) : null),
    [status, language, code]
  );
  if (!data) return <Original />;
  return (
    <div className="sp-app-block">
      <Results key={JSON.stringify([message.threadId, message.id, index])} data={data} />
      <details>
        <summary>View source</summary>
        <Original />
      </details>
    </div>
  );
}
