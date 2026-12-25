<p align="center">
  <img src="assets/superpowers.svg" alt="" width="200">
</p>

<h1 align="center">BB Superpowers</h1>

<p align="center">
  A sidebar and chat tools for running several agents in BB. See who needs a reply, what’s still running and what’s ready to review.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="https://getbb.app/marketplace/superpowers">Marketplace</a> ·
  <a href="docs/guide.md">Guide</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="LICENSE">MIT</a>
</p>

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="screenshots/compact-dark.png">
  <source media="(max-width: 560px)" srcset="screenshots/compact-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/threads-dark.png">
  <img src="screenshots/threads.png" width="100%" alt="Checkout review needs a decision. The sidebar links directly to Receipt copy, one of three children.">
</picture>

**Three agents, one question.** The payment test is running and the refund email is queued. The agent writing the receipt needs to know whether to show the full address or just the city. Select **Receipt copy** under **Checkout review** to answer it. The other two chats stay grouped under the same parent.

## What can I do with it?

- **Catch up.** Open [Needs you](#go-straight-to-the-next-decision) for questions and errors. Use **Activity** to see what’s running, queued or unread.
- **Check the work.** Inspect a [child chat’s branch and checks](#when-the-work-is-done), watch a [browser test](docs/guide.md#choose-a-browser) or [mark a video frame](#review-a-cut-or-a-screenshot) and add the timecode to your draft.
- **Pick up later.** [Pin a result](#keep-the-final-cut-handy) for your next visit or [ask a bot to call you back in BB](#talk-to-your-bot) when it finishes.

## Install

You need **BB 0.52.0 or later** and Git on the BB server. The sidebar needs no extra account or API key. Install the Marketplace release once on the server.

```sh
bb plugin install superpowers@bb-community
```

Review the source in BB’s install prompt. Community plugins run with full trust. For development builds from the default branch, use `bb plugin install https://github.com/itsjustanks/bb-plugin-superpowers`.

1. In **Settings → Appearance**, set **Sidebar thread list** to **Superpowers**. Choose it for **Navigation** too if you want the compact shortcuts.
2. In **Settings → Plugins → Superpowers**, turn on **Expandable sub-agents**. Leave **Fold sub-agents into their parent chat** on.
3. Open a chat with children and select its count. Turn on **Main chats** to keep the child you use most at the top.

**Looking for the browser controls?** On desktop, enable **Chat tools in desktop composer** under **Settings → Plugins → Superpowers → This device**. Open an existing chat and choose **Chat tools → Tools → Browser**. [Choose a browser](docs/guide.md#choose-a-browser)

Already using Chat Sidebar? Your folders stay there. Switch back in Appearance at any time. [Match the screenshots or troubleshoot setup](docs/guide.md#first-run)

## Go straight to the next decision

**All** keeps the chat tree. **Needs you** opens the exact chat waiting for a reply and separates failures from questions. **Activity** shows work in progress, queued messages and unread results. Your folders live under **View options**.

Open **Since your last visit** to see recent replies, supporting files and a saved recap where available. The summary loads on demand. You can also reopen **Chat tools → Tools → Recent activity**.

For a written handover, choose **+ → Inline brief → Catch me up**. Review the request in the composer and send it when ready. It asks the agent to flag decisions first, then cover progress, blockers and the next step.

Open **Thread context → Tasks** just below **Child threads** to see what the parent is working on, what’s blocked and what’s done. In a child, choose **This chat** to see its own checklist. On a phone, use **Chat tools → Tools → Tasks**.

A pulsing dot marks the step in progress. Select a linked title to open the ticket in **BB Tasks**. To save a new step, select **+**, check the board and chat, then choose **Add to BB Tasks**. [How plans and linked BB Tasks work](docs/guide.md#parent-tasks)

## Get a brief without leaving the chat

Choose **+ → Inline brief** or search for **GenUI** in BB’s command palette. **Review email** puts the ask, message and a copyable reply together. **Explore results** turns a tool result into a shortlist, comparison or chart. You can also compare screenshots, make a timecoded cut list and check which build went live. Each shortcut adds an editable request to your draft and keeps your mentions and attachments.

For automatic suggestions, enable **Suggest interactive MCP results** in Superpowers settings, or **Visual replies** in a bot’s rules. New sessions get the [Inline results skill](skills/inline-results/SKILL.md). Its [email layouts](skills/inline-results/references/email.md) work with Slashy and other mail tools. A suggestion stays in chat. After a save, the agent can show **Open in Slashy** for a verified draft link and **Copy draft** for the saved text. Neither button sends mail.

![A fictional workshop email rendered by ComicBit’s Generative UI in BB, with a suggested reply, message tab and Copy reply button](screenshots/inline-email.png)

For inline cards, open **Settings → Plugins → Superpowers → Sidebar setup**. Review the optional [Generative UI](https://getbb.app/marketplace/genui) install from ComicBit or manage your existing copy. Under **Visual shortcuts**, save up to three requests in this browser. [See the shortcuts and setup guide](docs/guide.md#inline-briefs)

If your agents use apps with hundreds of tools, review the optional [CLI Manager](https://github.com/itsjustanks/bb-plugin-cli-manager) install in the same place. It turns an app’s MCP server into one command and asks you before anything risky runs. [What it does](docs/guide.md#cli-manager)

## Give each pin a job

Choose **Pin as bot** to keep a main conversation above the chat list. The tray opens **Bots and inbox**. See who has new items, call the primary bot or open a bot’s settings. **Memory** shows shared notes written from that chat. **Schedules** shows automations targeting it.

Open the gear and choose **Rules → Use focused setup**. Give the bot a purpose, link the chats it should check and choose which apps to prefer. Preview the instructions before saving.

Ask your project lead to check what’s blocked and your reviewer to flag missing tests. Each pinned chat has its own settings. **Focus mode** keeps the next action clear. For progress cards and visual comparisons, Sidebar setup recommends [Generative UI](https://github.com/ComicBit/bb-plugin-genui). Both options work independently.

Rules are off by default. Enabling them takes effect at the next provider session. A saved briefing can go to that chat’s provider. App preferences grant no permissions. [See the setup screen](screenshots/assistant.png) · [Choose a bot’s context](docs/guide.md#bots)

<p align="center">
  <a href="screenshots/assistants.png"><img src="screenshots/assistants.png" width="32%" alt="Bots and inbox showing each bot, its status, pending items and settings"></a>
  <a href="screenshots/inbox.png"><img src="screenshots/inbox.png" width="32%" alt="Helpdesk inbox with two example ticket IDs and controls to manage the signing key"></a>
  <a href="screenshots/user-servers.png"><img src="screenshots/user-servers.png" width="32%" alt="User servers grouped by name and filtered by provider"></a>
</p>

**Inbox** lets a signed webhook flag a ticket for the right bot. A badge shows how many references are waiting. Ask the bot to check them when you’re ready. Receiving a reference starts no agent work and sends no reply. [Connect a sender](docs/guide.md#webhook-inboxes)

**MCP connections → User servers** shows which providers have each server configured on a machine. Use **Apps** in a chat to narrow the list to BB, user or project connections. [How discovery works](docs/guide.md#user-servers)

## From a tool result to a working view

For a specific answer, open its **…** menu and choose **Draft interactive view**. The draft points to that reply. You decide when to send it.

Open **Chat tools → Tools → MCP connections** to check which BB connections are on for this chat and which servers are configured by its provider.

- **Interactive MCP apps** checks a connection enabled for this chat. BB Gateway handles saved headers and sign-in. Check the connection, hostname and arguments before choosing **Run once**.
- **Find a Composio tool** searches one connected account after review. You can copy a tool name or put a request in the draft. Searching never runs a matching tool.
- **Make a searchable list** asks your agent to organize a result already in the conversation. Filter and expand email summaries or tickets locally. No companion installation is required.
- **Visualize last result** drafts a request for a Generative UI card.

<p>
  <a href="screenshots/tools.png"><img src="screenshots/tools.png" width="32%" alt="Phone composer with Chat tools open"></a>
  <a href="screenshots/results.png"><img src="screenshots/results.png" width="32%" alt="Searchable results from an example inbox"></a>
  <a href="screenshots/mcp-review.png"><img src="screenshots/mcp-review.png" width="32%" alt="A chart app asks for permission to run a tool once"></a>
</p>

BB can keep authenticated results and native tool events inside a provider. Superpowers renders supported app references and self-contained resources in assistant replies. [Supported servers, examples and privacy](docs/mcp-apps.md)

## Review a cut or a screenshot

Open an MP4 from chat and select **Annotate**. Step to the frame, circle a caption with the red **Pen** and write “Move this above the controls.” Select a comment marker and press **Loop** to replay the edit. On a phone, expand the frame and pinch to zoom.

**Show exactly where the caption should go.** Open **Studio** in the viewer, choose a colour and font, then drag the caption inside the safe area. Set two keyframes to preview a move. **Add as comment** records the position and style at the playhead. **Export** downloads a clean or marked PNG. Save a preset to reuse the look on the next cut. [Media Studio guide](docs/guide.md#media-studio)

**Add to chat** puts open comments, timecodes and positions in your existing draft. Select **Attach drawing** to include a JPEG of the pen marks. You decide when to send it.

**Hand the cut to your agent.** Send the review with a request like “Apply these notes to a new cut. Keep the original and show me where each change landed.” The bundled [Media Studio skill](skills/media-studio/SKILL.md) guides the agent through shot selection, typography, motion, audio and render checks. It works with your existing production tools, including HyperFrames and FFmpeg when available.

**Got another cut?** Keep both files. Open the new one in the same chat, choose **Compare** and drag the divider. If the editor trimmed the intro, line up one comment and choose **Align all**. Mark the changes you like **Fixed**, then choose **Add open to chat**. Only the remaining edits go into the draft, with their new times. [Compare revisions](docs/guide.md#compare-revisions)

For a screenshot, use **Annotate** in the file preview or **Annotate image** in a message’s menu. [Supported previews and shortcuts](docs/guide.md#media-review)

## Keep the final cut handy

Choose **Pin output** on the reply that records a decision, or pin the file in **Chat tools → Tools → Files**. Open **Pinned outputs** in Thread context or Chat tools to jump back to the exact message or preview the file. Rename it “Approved cut” without changing the filename. [What a pin saves](docs/guide.md#pinned-outputs)

## Give Browser the chat area

On desktop, a single BB Browser pane opens full width by default. **Back to chat** keeps the page open. The **×** beside it closes the browser tab. Keep a side-by-side layout by turning off **Open Browser full width** in [This device](docs/guide.md#browser-width).

**Working with just a server?** Open **Chat tools → Tools → Browser**, choose **Headless browser** for a trusted test and select **Add to draft**. Add what you want checked and send. Your chat stays on its machine. Watch the live preview or stop that session. BB launches headless Chrome without its sandbox, so use it only for pages you trust.

Need a signed-in tab? Choose a connected BB Desktop or Browser Bridge profile explicitly. An installed Ego skill can also appear for an access check. In BB Desktop’s Browser, use **Browser workflows** to learn a short sequence, then check each highlighted control before clicking. [Browser setup, approvals and limits](docs/guide.md#choose-a-browser)

## Two chats called “Checkout flow”

Type `@flow` in BB’s composer. **Pinned · Codex** tells you which chat you meant before you send. If you archive a referenced thread later, its badge changes in the conversation. The label stays out of the prompt.

![The BB composer shows two Checkout flow results, one pinned in Codex and one open in Claude.](screenshots/mentions.png)

## Switch providers without losing your place

BB gives each provider its own thread. Superpowers groups a recognized handoff into one sidebar row. Open **Sessions** to read either history.

| Your choice | What happens |
| --- | --- |
| **Group only** · default | The newest chat opens from the shared row. Both BB titles and pins stay as they were. |
| **Replace** | Preview the change, then give the new chat the previous title and pin position. The earlier chat gets a provider label and loses its pin. |
| **Show separately** | Split the row again. Any title or pin changes you made stay in BB. |

[See a handoff and configure Replace](docs/guide.md#provider-switches)

## On a small screen

<p align="center">
  <a href="screenshots/phone-sidebar.png"><img src="screenshots/phone-sidebar.png" width="32%" alt="Phone drawer pointing to Receipt copy, the child waiting for a reply"></a>
  <a href="screenshots/phone-family.png"><img src="screenshots/phone-family.png" width="32%" alt="Child picker showing which agent is working, idle or queued"></a>
  <a href="screenshots/phone-mentions.png"><img src="screenshots/phone-mentions.png" width="32%" alt="Two matching chat names with distinct provider and pin badges above the phone composer"></a>
</p>

**Send work to a child.** Write in an existing chat. Open the arrow beside **Send**, or hold **Send** in a compact touch layout. Choose **Send as new subthread**. The child uses the selected model and reports back here. BB reuses the workspace for machine-based providers and passes a workspace hint to server-based providers. **Open** takes you to the new chat.

**Move a child out.** Expand a parent in the Superpowers sidebar, hold a child row and drag to **Move to top level**. Release inside the target to keep the chat and its history as a separate conversation. **Undo** restores its parent.

Tap the header count to switch children. Choose **Adaptive**, **Comfortable** or **Compact** under **This device**. Adjust **UI Scale** in BB to resize text across the app, including the sidebar. The desktop composer shortcut stays optional and double-click still renames a title. [Phone, desktop and split views](docs/guide.md#screen-layouts)

## When the work is done

**Check the branch before archiving.** Open **Thread context → Child threads** to see which children share the parent’s checkout, which branches are merged, and which still have edits. Hover over a row or focus it with the keyboard to reveal **Review for archive**. On a phone, tap the child count in the header.

Expand a child’s change count or PR number to see the branch, file totals, CI checks and review. The local merge check and GitHub status can differ. Neither confirms a deployment.

The review checks the selected chat again before you archive it. If BB could remove a worktree, it shows the branch, target and local commit. The plugin never merges code or removes files itself. Review requires BB’s **Automations** plugin to check schedules. [See the checklist and retention rules](docs/guide.md#archive-review)

## Talk to your bot

Open a bot you pinned and look above its composer. **Brief** prepares a request you can edit before sending. **Call** opens voice controls and shows when a callback is set or voicemail is waiting.

Tap the phone beside a bot and choose **Start call**. Say what you need, tap **Finish**, then edit the transcript or send it. The reply stays in that same chat. When your device has a local voice, it can read a short excerpt aloud.

For a conversation without tapping Send, turn on **Hands-free** for that call. A pause after speech sends your message. The mic opens again after a spoken reply. BB handles transcription and each message uses the chat’s normal account, permissions and tools. [How calls work](docs/guide.md#voice-calls)

**Interrupt & talk** stops the spoken reply and opens the mic for a follow-up. It turns off hands-free sending so you can check the new transcript first.

**Need to step away?** While a bot is working, tap its phone button and choose **Call me when done**. Answer in BB to hear the reply or read it later in **Voicemail**. No extra model, phone number or voice subscription is required. [Callbacks and privacy](docs/guide.md#callbacks-and-voicemail)

**Want lock screen alerts?** Check **Phone alerts** in the call sheet or **Settings → Plugins → Superpowers → Bot callbacks** in BB. Enable notifications for this server on your phone and send a test from your computer. [Phone setup](docs/guide.md#get-a-callback-on-the-lock-screen)

## What stays in BB

Superpowers uses BB’s existing chats and provider accounts. It reads thread metadata for badges and checks the first request of a possible handoff. Your device stores layout switches, media reviews and Studio presets. BB holds chat histories, output references, chat pins and archives. [Data, permissions and switching back](docs/guide.md#data-and-switching-back)

The screenshots use fictional chats and services in a BB test window. The MCP app example uses the official MCP Apps client.

## Development

Use Node.js 24, npm and the BB CLI. Run these checks from the repository root before opening a pull request.

```sh
npm ci
npm run typecheck
npm test
bb plugin build
bb plugin publish --check --source github .
```

The last command validates the Marketplace listing locally. [Testing and contributions](docs/guide.md#contributing)

## Credits

Superpowers is an independent adaptation of [Chat Sidebar v0.2.16](https://github.com/seoperin/bb-plugin-chat-sidebar/tree/8a353e8da05c65cb1525510501b94f8c2517375a) by **Evgeniy Perin**. The original MIT copyright and license remain in [LICENSE](LICENSE). See the [third-party notices](THIRD_PARTY_NOTICES.md) for additional credits.

Media Studio uses timeline, layer and motion code from [Pixel Point’s Toolcraft](https://github.com/pixel-point/toolcraft). Its [component library](https://toolcraft.sh/components) inspired the editing controls.
