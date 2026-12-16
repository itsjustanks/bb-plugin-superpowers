import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { routeName } from "./assistant-contract";

const id = z.string().regex(/^[\w-]{1,160}$/);
const source = z.enum(["claude-user", "codex-config", "opencode", "gemini"]);
const transport = z.enum(["stdio", "http", "sse"]);
const item = z.object({
  source, name: routeName, transport, imported: z.boolean(), importable: z.boolean(),
}).strict();
const scan = z.object({
  hostId: id, projectPath: z.null(), found: z.array(z.object({
    name: z.string(), source: z.string(), transport: z.string(), existing: z.string().nullable(), importable: z.boolean(),
  })), unreadable: z.array(z.unknown()),
});

export const userMcpRpc = {
  user_mcp_servers: {
    input: z.object({ hostId: id }).strict(),
    output: z.object({
      hostId: id, partial: z.boolean(), items: z.array(item).max(400),
    }).strict(),
  },
};
export type UserInventory = z.infer<typeof userMcpRpc.user_mcp_servers.output>;

type Sdk = BbPluginApi["sdk"];
export async function userMcpServers(sdk: Sdk, hostId: string): Promise<UserInventory> {
  // Only the built-in import scanner reads provider files. Never send the
  // addresses, local commands, directory names, raw errors or headers to React.
  try {
    const result = await sdk.plugins.callRpc({ pluginId: "bb--mcp-gateway", method: "imports.scan",
      input: { hostId, projectPath: null }, outputSchema: scan });
    const { hostId: owner, found, unreadable } = scan.parse(result);
    if (owner !== hostId) throw Error();
    const items: UserInventory["items"] = [];
    const seen = new Set<string>();
    let partial = unreadable.length > 0;
    for (const row of found) {
      const parsed = item.safeParse({ source: row.source, name: row.name, transport: row.transport,
        imported: row.existing !== null, importable: row.importable && row.transport !== "stdio" });
      if (!parsed.success) { partial = true; continue; }
      const key = JSON.stringify(parsed.data);
      if (seen.has(key)) continue;
      if (items.length >= 400) { partial = true; break; }
      seen.add(key);
      items.push(parsed.data);
    }
    return { hostId, partial, items: items.sort((a,b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source)) };
  } catch {
    throw new Error("BB couldn’t inspect user servers on this machine.");
  }
}
