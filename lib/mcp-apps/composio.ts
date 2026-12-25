import { bounded, object, type Data } from "./content";

export const searchTool = "COMPOSIO_SEARCH_TOOLS";
export const searchLimit = 240;
export type ToolMatch = {
  name: string;
  toolkit: string;
  connected: boolean | null;
  required: string[] | null;
};

// Composio Connect advertises a search tool without a ui:// resource.
// Never infer a connection from its label or treat another server as Composio.
export function offersSearch(url: URL, tool: Data, schema: Data) {
  if (url.href !== "https://connect.composio.dev/mcp" || tool.name !== searchTool) return false;
  if (object(tool._meta) && ("ui" in tool._meta || "ui/resourceUri" in tool._meta)) return false;
  const fields = schema.properties;
  return schema.type === "object" && object(fields) && object(fields.queries) && fields.queries.type === "array"
    && object(fields.session);
}

export function searchArgs(query: string) {
  return { queries: [{ use_case: query }], session: { generate_id: true } };
}

const identifier = (s: unknown): s is string =>
  typeof s === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(s);

// Do not forward accounts, sessions, task instructions, API defaults, raw
// schemas or untrusted descriptions. Only the fields needed for the picker.
export function searchMatches(result: Data): ToolMatch[] | null {
  if (result.isError || !bounded(result, 1024 * 1024)) return null;
  let envelope: unknown = result.structuredContent;
  if (!envelope && Array.isArray(result.content) && result.content.length === 1) {
    const item: unknown = result.content[0];
    if (!object(item) || item.type !== "text" || typeof item.text !== "string") return null;
    try {
      envelope = JSON.parse(item.text);
    } catch {
      return null;
    }
  }
  if (!object(envelope) || envelope.successful === false || envelope.error) return null;
  const data = envelope.data ?? envelope;
  if (!object(data) || !Array.isArray(data.results)) return null;
  const status = new Map<string, boolean | null>();
  if (Array.isArray(data.toolkit_connection_statuses)) {
    for (const t of data.toolkit_connection_statuses) {
      if (!object(t) || !identifier(t.toolkit) || typeof t.has_active_connection !== "boolean") continue;
      const key = t.toolkit.toLowerCase();
      status.set(key, status.has(key) ? null : t.has_active_connection);
    }
  }
  const matches = new Map<string, ToolMatch>();
  const schemas = object(data.tool_schemas) ? data.tool_schemas : {};
  for (const row of data.results) {
    if (!object(row)) continue;
    for (const names of [row.primary_tool_slugs, row.related_tool_slugs]) {
      if (!Array.isArray(names)) continue;
      for (const name of names) {
        if (!identifier(name) || matches.has(name)) continue;
        const tool = Object.hasOwn(schemas, name) ? schemas[name] : null;
        const valid = object(tool) && (tool.tool_slug === undefined || tool.tool_slug === name);
        const toolkit = valid && identifier(tool.toolkit) ? tool.toolkit : "";
        const schema = valid && object(tool.input_schema) ? tool.input_schema : null;
        const required = schema && Array.isArray(schema.required) && schema.required.every(identifier)
          ? schema.required.slice(0, 12)
          : null;
        matches.set(name, { name, toolkit, connected: status.get(toolkit.toLowerCase()) ?? null, required });
        if (matches.size === 12) return [...matches.values()];
      }
    }
  }
  return [...matches.values()];
}
