<p align="center">
  <img src="assets/superpowers.svg" alt="" width="200">
</p>

<h1 align="center">BB Superpowers</h1>

<p align="center">
  See which agent needs you. Keep both chat histories when you switch providers.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="docs/guide.md">Guide</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="LICENSE">MIT</a>
</p>

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="screenshots/compact-dark.png">
  <source media="(max-width: 560px)" srcset="screenshots/compact-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/threads-dark.png">
  <img src="screenshots/threads.png" width="100%" alt="Checkout review needs a decision. Its sidebar branch shows three child chats, with Payment retries marked Main.">
</picture>

**One checkout, three agents.** The payment test is running, the refund email is queued, and the receipt is ready for review. Select the **3** in the sidebar to see the children. Select *Checkout review* to answer the parent’s question.

## Install

You need **BB 0.52.0 or later** and Git on the BB server. Superpowers needs no API key or paid account.

```sh
bb plugin install https://github.com/itsjustanks/bb-plugin-superpowers
```

Review the source in BB’s install prompt. Plugins run with full trust. This command follows the repository’s default branch.

1. In **Settings → Appearance**, set **Sidebar thread list** to **Superpowers**. Choose it for **Navigation** too if you want the compact shortcuts.
2. In **Settings → Plugins → Superpowers**, turn on **Expandable sub-agents**. Leave **Fold sub-agents into their parent chat** on.
3. Open a chat with children and select its count. Turn on **Main chats** to keep the child you use most at the top.

Already using Chat Sidebar? Your folders stay there. Switch back in Appearance at any time. [Match the screenshots or troubleshoot setup](docs/guide.md#first-run)

## Get a brief without leaving the chat

Choose **+ → Inline brief** to catch up, compare options, review evidence or refresh a previous brief. Superpowers appends an editable request after your draft and keeps your mentions and attachments. You decide when to send. The agent can answer with an inline Gen UI card or plain text. [See all four requests](docs/guide.md#inline-briefs)

## Give each pin a job

Choose **Pin as bot** to keep one main conversation above your chats. Expand its row to open subthreads or reach your other bots. Each bot keeps its own history, inbox and settings. A dot on the arrow flags activity inside.

Open the gear and choose **Rules → Use focused setup**. Give the bot a purpose, link the chats it should check and choose which apps to prefer. Preview the instructions before saving.

Ask your project lead to check what’s blocked and your reviewer to flag missing tests. Each pinned chat has its own settings. **Focus mode** keeps the next action clear. For progress cards and visual comparisons, Sidebar setup recommends [Generative UI](https://github.com/ComicBit/bb-plugin-genui). Both options work independently.

Rules are off by default. Enabling them takes effect at the next provider session. A saved briefing can go to that chat’s provider. App preferences grant no permissions. [See the setup screen](screenshots/assistant.png) · [Choose a bot’s context](docs/guide.md#bots)

<p align="center">
  <a href="screenshots/assistants.png"><img src="screenshots/assistants.png" width="32%" alt="One main bot expanded to show Helpdesk and Mail, each with its own call button"></a>
  <a href="screenshots/inbox.png"><img src="screenshots/inbox.png" width="32%" alt="Helpdesk inbox with two example ticket IDs and controls to manage the signing key"></a>
  <a href="screenshots/user-servers.png"><img src="screenshots/user-servers.png" width="32%" alt="User servers grouped by name and filtered by provider"></a>
</p>

**Inbox** lets a signed webhook flag a ticket for the right bot. A badge shows how many references are waiting. Ask the bot to check them when you’re ready. Receiving a reference starts no agent work and sends no reply. [Connect a sender](docs/guide.md#webhook-inboxes)

**MCP connections → User servers** shows which providers have each server configured on a machine. Use **Apps** in a chat to narrow the list to BB, user or project connections. [How discovery works](docs/guide.md#user-servers)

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
  <a href="screenshots/phone-sidebar.png"><img src="screenshots/phone-sidebar.png" width="32%" alt="Phone drawer with the bot above folders and three expanded child chats"></a>
  <a href="screenshots/phone-family.png"><img src="screenshots/phone-family.png" width="32%" alt="Child picker showing which agent is working, idle or queued"></a>
  <a href="screenshots/phone-mentions.png"><img src="screenshots/phone-mentions.png" width="32%" alt="Two matching chat names with distinct provider and pin badges above the phone composer"></a>
</p>

Tap the count in the header to switch children without opening the drawer. **Chat tools** brings open panel tabs and message search to the composer. On desktop, double-click a title to rename it. [Phone, desktop and split views](docs/guide.md#screen-layouts)

## When the work is done

**Archive child threads** tells you which chats can close and why others stay open. You confirm that you saved the results and merged any changes. The plugin never merges code for you. Review requires BB’s **Automations** plugin to check schedules. [See the checklist and retention rules](docs/guide.md#archive-review)

## Talk to your bot

Tap the phone beside a bot and choose **Start call**. Say what you need, tap **Finish**, then edit the transcript or send it. The reply stays in that same chat. When your device has a local voice, it can read a short excerpt aloud.

For a conversation without tapping Send, turn on **Hands-free** for that call. A pause after speech sends your message. The mic opens again after a spoken reply. BB handles transcription and each message uses the chat’s normal account, permissions and tools. [How calls work](docs/guide.md#voice-calls)

## What stays in BB

Superpowers uses BB’s existing chats and provider accounts. It reads thread metadata for badges and checks the first request of a possible handoff. Your device stores layout switches. BB owns the histories, pins and archives. [Data, permissions and switching back](docs/guide.md#data-and-switching-back)

The screenshots show the installed plugin and BB composer with fictional chats in a test window.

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
