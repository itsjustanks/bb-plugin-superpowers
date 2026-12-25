# Interactive results in BB

An MCP connection can return a list of messages without providing a mail interface. A tool that supports [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview) also advertises a view, usually a `ui://` resource. Superpowers supports both kinds of results. It runs in BB’s assistant message renderer, so it works with different providers.

## Start with the result you have

On a finished assistant reply, open **… → Draft interactive view**. Superpowers adds a request to the current chat with a link to that reply. It leaves the original reply, existing draft and attachments alone and sends nothing automatically. The action works even if the desktop composer shortcut is off. It is hidden when editing queued messages or viewing an embedded conversation.

Choose **+ → Inline brief → Review email** in a chat with a Slashy or other email result. Ask for the message and a proposed reply in place. With Generative UI, the agent can use a **Reply** tab with **Copy reply** and a **Message** tab with the original ask. Copying changes only your clipboard. A suggested reply is unsaved until you request and confirm a separate save. After a confirmed save, a matching Slashy editor link gives the reader **Open in Slashy**. **Copy draft** uses the saved text. Each action appears only when the result supplies the necessary data. If Generative UI is off, the agent can give the same destination as a labeled link.

These buttons use the result in the conversation. They work even when the mail connector has no MCP App. Opening the draft uses your existing Slashy access. The prompt never requests a send or a second save.

When all the agent has is a link, ask it to read the original through the intended account if you want to supply the missing content. Generating a card never requires opening a hosted editor or creating a page. The existing reply remains unchanged.

For more choices, open **Chat tools → Tools → MCP connections** in an existing chat. On desktop, enable **Chat tools in desktop composer** in **This device** first. If the shortcut opens Messages, select **Tools**.

- **Make a searchable list** drafts a request for a local card. This is useful for a set of email summaries, tickets or changes. Type to filter across all rows, select a row to read its detail, or press Escape to clear the filter. Superpowers renders this card without a companion plugin.
- **Visualize last result** drafts a request for an inline [Generative UI](https://github.com/ComicBit/bb-plugin-genui) card or a short text answer. Choose this for a comparison or chart.
- **Interactive MCP apps** appears for enabled BB Gateway connections. Choose **Check for apps** to request the server’s tool list. **Open** loads a compatible view. **Ask in chat** adds a reference to your draft so the agent can include the app in its next reply.

The draft actions keep existing text and attachments. Review the draft before sending. Sending starts an ordinary provider turn. The summary prompts ask the agent to use the result already in the conversation and avoid repeating the action. The answer may be incomplete or mistaken. Verify consequential details against the source.

<p>
  <img src="../screenshots/results.png" width="32%" alt="Searchable fictional inbox with the first result expanded">
  <img src="../screenshots/mcp-preview.png" width="32%" alt="Embedded weekly delivery chart">
  <img src="../screenshots/mcp-review.png" width="32%" alt="Host review of the server, tool and arguments for one request">
</p>

## Set a preference

**Settings → Plugins → Superpowers → Suggest interactive MCP results** adds a short hint and the optional [Inline results skill](../skills/inline-results/SKILL.md) to new top-level sessions. It starts off. For bots with their own rules, use **Visual replies** instead. Neither preference grants access to an account. A running provider may keep its earlier instructions. The draft actions are available immediately.

BB 0.52 exposes assistant Markdown to plugins. It can leave the original tool output, resource reference or sign-in session inside the provider. Superpowers does not intercept every native tool event, rewrite older replies or retrieve previous inboxes. An agent can only summarize the information available to it.

## Open a connected app

The plugin checks the current thread, project, connection and enabled tools. It contacts an eligible server only on request. Connected views use anonymous public HTTPS Streamable HTTP on the standard port, with public IPv4 resolution. The server must be enabled in BB Gateway for that chat. Connections requiring sign-in, custom headers, query parameters, private networks or local processes stay with their original client. Superpowers does not copy tokens. The provider inventory can include servers that are absent from Gateway.

Read the hostname above a view. A tool request shows its name and exact arguments. **Run once** gives that app the result of one request, which may change service data or cost money. **Decline** rejects it. An app can also propose a text draft or HTTPS link. Each has its own review. Adding text never submits it. A link opens separately.

A tool may offer a view without any attached result. A model-only tool can display data included in the message but cannot be run by the app. If a request ends without a confirmed result, check the service before attempting it again. Closing an app ends the local session and requests remote session termination where supported. Closing cannot undo a request already accepted by the service. Reopen after ten minutes of inactivity or if access changes.

## Author a response

These examples belong in an **assistant response**. User messages and source file previews keep BB’s normal formatting. A disabled or competing renderer can leave a code block visible. Use BB’s renderer picker for that language if prompted.

### A searchable list

A finished `mcp-result` fence describes an agent-written snapshot. Use only the fields below. The title and item titles are required. Optional fields must be short strings. Limit the list to 50 entries and 65,536 characters total. Omit identifiers, sensitive text and raw response bodies.

```mcp-result
{
  "title": "Inbox · Tuesday",
  "items": [
    { "title": "Checkout copy", "subtitle": "Morgan", "status": "Reply", "detail": "Confirm the receipt wording." },
    { "title": "Launch checklist", "status": "Review", "detail": "Check the accessibility pass." }
  ]
}
```

The card uses plain text. It cannot open a URL, call an account or send a reply. All filtering stays in this view.

### A view advertised by a server

Use the actual BB connection slug and an advertised tool name. For example, a chat with a matching sample server can show the following directive on its own line.

```text
::mcp-app{server="charts" tool="summary"}
```

If a result is already available, use a closed `mcp-app` JSON fence with the permitted display data. The person opening it can inspect the supplied data first. The app receives the data in its sandbox. Discovery and resource reads do not submit that result to the server.

```mcp-app
{
  "server": "charts",
  "tool": "summary",
  "arguments": { "week": "Friday" },
  "toolResult": { "content": [], "structuredContent": { "reviews": 18 } }
}
```

A supplied result is message content. It does not attest that an action succeeded. Never include credentials or private metadata in an answer. Fences, arguments and HTML are part of the conversation history.

### An embedded resource

For [MCP-UI](https://mcpui.dev/) compatibility, `mcp-ui` and `mcp-app` also accept one self-contained HTML resource, including a resource in a tool result’s `content` array. A preview can use inline scripts. Open only views you trust. The following small example works without a server.

```mcp-ui
{
  "resource": {
    "uri": "ui://demo/notes",
    "mimeType": "text/html",
    "text": "<main><details><summary>Review notes</summary><p>Two checks passed.</p></details></main>"
  }
}
```

The host supports UTF-8 text or base64 HTML up to 1 MiB, including the standard `text/html;profile=mcp-app` MIME type. It supports inline initialization, input and result notifications, theme, resize, inspection of the current view, reviewed links, draft proposals and reviewed calls to allowed tools sharing the same view. Embedded pages never receive a connected session. The sandbox blocks external scripts, fonts, frames and network calls. An app that depends on a CDN, remote DOM, an external URL, login cookies, sampling or direct model context updates may be unavailable. Use the original tool or a list summary in that case.
