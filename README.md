# BB Superpowers

Run several agents in [BB](https://getbb.app) and pick up where you left off. See **who needs a decision**, **what changed** and **where the work lives** without reading every thread again.

[**Install from the Marketplace**](https://getbb.app/marketplace/superpowers) · [Quick start](#install) · [Projects](#open-a-project) · [Artifacts](#open-a-dashboard-in-the-chat) · [Companion plugins](#choose-your-companions) · [Guide](docs/guide.md) · [Changelog](CHANGELOG.md) · [MIT](LICENSE)

[![Northstar opens in its project orchestrator with project tools beside it.](screenshots/showcase/projects.png)](docs/guide.md#project-channels)

## Where do I start?

A checkout test is running. The refund email is still a draft. Yesterday’s launch dashboard is somewhere in another chat. Here’s where to look.

| I want to… | Open |
| --- | --- |
| Coordinate work across chats | [Project tools](#open-a-project) |
| See which threads are running | [Threads above the composer](docs/guide.md#thread-activity) |
| Answer the agent waiting on me | [Needs you](#go-straight-to-the-next-decision) |
| Get back up to speed before replying | [Work so far](#pick-up-where-you-left-off) |
| Reopen a dashboard, file or answer | [Artifacts](#open-a-dashboard-in-the-chat) |
| Give a side task its own context | [Send as subthread](#keep-a-side-task-separate) |
| Split work across models and verify the result | [Agent swarm](docs/guide.md#agent-swarm) |
| Give an assistant a job and an inbox | [Pin as bot](#give-each-pin-a-job) |
| Show an editor the exact frame to change | [Media Studio](#review-a-cut-or-a-screenshot) |
| Read a draft, explore a tool result or check a deployment | [Inline brief](#get-a-brief-without-leaving-the-chat) |
| Find a decision after a week away | [Pinned outputs](#keep-the-final-cut-handy) |

## Install

Install on the server running **BB 0.52.0 or later**. You need Git. The sidebar works with your existing providers and needs no extra key.

```sh
bb plugin install superpowers@bb-community
```

Review the source in BB’s install prompt. Community plugins run with full trust.

1. In **Settings → Appearance**, set **Sidebar thread list** to **Superpowers**. Choose it for **Navigation** too if you want compact shortcuts.
2. New installs show children under their parent. If you turned this off, enable **Fold sub-agents into their parent chat** and **Expandable sub-agents** in **Settings → Plugins → Superpowers**.
3. Select the number beside a parent chat. Turn on **Main chats** to keep your most-used child at the top.

On a touch screen, **swipe left** from the middle of a chat row to reveal BB’s read and pin controls. Eligible chats also show **Archive**. Review the chat before confirming. A swipe alone never archives anything.

Try **+ → Artifacts** in an existing chat. It works with BB’s usual thread list too. If you’re coming from Chat Sidebar, your folders stay there. Switch back in Appearance at any time. [Match the screenshots or troubleshoot setup](docs/guide.md#first-run)

## Open a dashboard in the chat

[![The Artifacts library shows a launch dashboard, accessibility report, payment test results and a pinned checklist with their original chats.](screenshots/showcase/artefacts.png)](docs/guide.md#artifacts)

**In one chat**, choose **+ → Artifacts**. A tab opens beside the conversation. Pick a page to use it, a pinned file to preview it, or a saved reply to jump to the original message.

**Seeing source code when you tap an HTML report?** Open Superpowers settings, search for **HTML**, then choose **Make HTML preview the default**. Close the old file tab and tap the link again. Large reports open in a sandboxed preview with a **Source** switch. [HTML preview and limits](docs/guide.md#html-reports)

**Across chats**, open **Artifacts** in BB’s main menu. Choose tiles or a list, search by name, filter by project or switch to **Archived chats**. Older pages load in batches. The arrow on a result takes you back to the chat that made it.

**Before you archive**, open **Storage** in a project or in Artifacts. Expand a chat to check its working files, identify its checkout or **Measure history** on demand. Save important originals somewhere durable. Pins depend on those files. Use **Handoff** to prepare a short summary with links to the source messages. [Storage and handoffs](docs/guide.md#storage-and-handoffs)

**For a new page**, enable [Thread Pages](https://getbb.app/marketplace/thread-pages), then choose **Draft a page request** in a top-level workspace chat. Add what you need and review the draft before you send. Try this request.

> Build a launch dashboard from the work in this thread. Show the unresolved checks first, group the rest by owner and let me filter by status. Keep it in this chat.

The dashboard stays in the chat’s storage. A future edit can update the same page. Superpowers never needs to install a plugin for each dashboard. [Page locations and limits](docs/guide.md#artifacts)

## Pick up where you left off

Look above the composer for the open chat’s current step under **Now**, or the name of a thread in progress under **Working on**. The desktop sidebar can show the same step and a running child’s name. Open the row to see **Related** threads, including children working in another project. Choose **Run** to follow the visible parent and its nested workers. **All working** shows active threads across BB. Select one to jump there. Your draft stays in the original chat.

[![The Work so far card shows the latest phone layout result, earlier keyboard tests and the current step above an unsent draft.](screenshots/showcase/recap.png)](docs/guide.md#work-so-far)

On desktop, read **Work so far** above the composer. Expand the card for the full summary and the current plan step. Select **Source messages** to check the original request or reply. On phones, tap the **Catch up** sparkles for **Since your last visit** or **Recent activity** in Chat tools. This leaves the space above the keyboard for your draft.

The card uses a current saved [Recap](https://getbb.app/marketplace/bb-recap) when available. Otherwise it draws on the agent’s recent replies already loaded in the chat. It never starts another model call.

## Keep a side task separate

Start writing “While you’re at it, check the checkout flow on phones.” Superpowers can suggest **Send as subthread**. For an unrelated request it can suggest **Send as new chat**. **Keep here** dismisses the suggestion and leaves your draft alone.

The check runs locally on eligible English drafts. It makes no model calls. Prefer to choose every time? Open **Send options → Send as new subthread**, or hold **Send** on a phone. [Draft checks and limits](docs/guide.md#thread-suggestions)

## Go straight to the next decision

[![Needs you puts a decision first and separates an unsent draft and a suggested reply. Activity shows working and queued chats.](screenshots/showcase/focus.png)](docs/guide.md#find-work)

The **Needs you** badge counts questions, approvals and errors. Open the tab to see **Decisions** first, followed by **Failed work**. Each row opens the exact chat, including a child waiting for your answer. **Optional follow-ups** starts open with unsent drafts and suggested replies. A neutral count appears when only optional items remain. On mobile, use the **All chats** menu to switch views or tap the count beside it to open **Needs you** directly.

Open **Live activity** from **Activity** or **Needs you** to find work across projects. Use **Inbox** to review requests or **Lanes** to compare active times. Search by parent, project, provider or thread. Expand a result for the current step, saved recap and **Thread health** when available. Choose **All chats** to check an idle thread.

In the sidebar, select a project’s thread count for a grouped list. The chevron expands the tree in place. Hover or keyboard-focus a row for a preview. On touchscreens, hold its subtitle or timestamp.

In your project orchestrator, expand **Threads → Related → Orchestrator inbox** to review decisions, failures and ready suggestions. Open a thread to respond or choose **Add to draft** to ask the orchestrator for advice. You control what gets sent. [Activity limits and privacy](docs/guide.md#thread-activity)

Open **Since your last visit** to see recent replies, supporting files and a saved recap where available. The summary loads on demand. You can also reopen **Chat tools → Tools → Recent activity**.

For a written handover, choose **+ → Inline brief → Catch me up**. Review the request in the composer and send it when ready. It asks the agent to flag decisions first, then cover progress, blockers and the next step.

## Open a project

Keep **Threads** for a list of parent chats, or choose **View options → Projects** to group work by project. In Projects, the project row opens its project orchestrator. It stays highlighted while selected and shows any ready reply suggestion. Tap **Orchestrator** in another project thread to get back. Expand it to see the other chats and subthreads. Switch back to Threads to see individual chat titles. You can change views on one device without changing anyone else’s layout.

Open **Projects** from BB’s menu to see every project, including ones with no chats yet. You can create tasks and save context before choosing an orchestrator. In any parent chat, **Project tools** opens beside your draft on desktop. Phones and small touch tablets open the chat first. Tap **Overview** or choose a section in **Project shortcuts** to fill the available space. On touch tablets, an open sidebar stays visible. **Chat** returns you to the same conversation and composer. On desktop the diagonal arrow expands the panel into a full project page.

[![A project, its main conversation and the work beside it.](screenshots/project-home.png)](docs/guide.md#project-channels)

**Edit project guides.** Open **Context → Project guides** for AGENTS.md, DESIGN.md, README.md and SECURITY.md. Start with an outline, jump to a heading and review the exact Markdown before saving. BB’s own .bb/AGENTS.md stays read-only.

**Guide Claude.** Under **Settings → Plugins → Superpowers → Agents**, **Use AGENTS.md with Claude** is on by default for new Claude workspace sessions. It sends a short reminder to parent and child chats. [Configure native loading and check the scope](docs/guide.md#claude-and-agentsmd).

**Give a project a lead.** Under **Agents**, turn on **Name and guide project orchestrators** to name the chosen parent `<Project name> (Orchestrator)` and offer it a short project brief. **Replace** carries that role across providers. The brief asks agents to verify work and return specific gaps to the same worker. [How orchestrators work](docs/guide.md#project-channels)

**Catch up.** Set the project status at the top of **Overview**. Add a short update about what shipped or what needs a decision. Expand **Work so far** for recent replies with links to the original chats. Use **Change** or the chevron next to **Project orchestrator** to choose another parent. Each chat keeps its own title. A confirmed provider **Replace** carries the role forward.

**Track the work.** Expand **Needs attention** to open a blocked thread. Once workers finish, review a suggested status update based on BB activity and an existing recap. You decide what to save. This adds no model requests or prompt text.

**Split the work.** Open **Threads** to see the orchestrator and its nested work. Expand a branch with the chevron or tap the eye to preview a recap or recent reply without leaving your chat. Use **+** on a project to start an independent thread, or choose **New subthread** on a chat to give it a worker. In **Tasks**, save your first task and BB creates a linked board if you need one. Switch between **List** and **Board** and open a task in BB Tasks to change its status.

**Coordinate a team.** In a parent chat, choose **+ → Agent swarm**. Try “Check the payment retry flow, fix the duplicate order and verify the receipt.” Start with **Plan only**. To authorize delegation, choose **Plan and delegate**, set a limit including the reviewer and read the request before sending. The coordinator can use different providers for implementation and review. [How model choice and usage work](docs/guide.md#agent-swarm)

**Keep the right context.** Open **Context** for BB’s workspace instructions, the root guide and links to project resources. Expand **Context sources** to see what Superpowers offers to agents. **Skills** groups project skills by origin. In **Knowledge**, open a reference and select text to add to the current draft. In **Memory**, choose whether to share working agreements with agents in this project.

**Organize an existing chat.** Choose **Move in sidebar** or **Threads → Bring a thread** to group it under another project. The original workspace, access and history stay together. To work in a different checkout, use **Continue in a project…** and review the handoff before sending.

New installations start in **Threads**. Projects keeps pins inside each project by default. Enable **Show pinned chats above projects** for a separate pin group. [Project settings and limits](docs/guide.md#project-channels)

**Group chats across projects.** Create a custom folder in **View options → Edit folders**. Drag a chat onto its name below the tabs, or open the folder and choose **Add chats**. The folder brings the chats, work counts and a short brief together. Sharing the brief is optional. [Choose which chats inherit it](docs/guide.md#folder-homes)

**Group related chats.** In **All**, hover over an avatar to reveal its grip. On a phone, press and hold the avatar. Drag onto another chat and slide right to preview the tree. Select **Move chat** to confirm. Its children follow it, and each chat keeps its workspace. BB can notify the new parent and start a turn.

To give a subthread its own place again, hover over the row and drag its grip onto **Move to top level**. On a phone, hold the child’s title to start dragging. Drag straight up or down between pins to change their order. **A–Z** keeps the rest alphabetical. Choose **Return to A–Z** on a pin to release its position. [Keyboard and phone controls](docs/guide.md#folders-and-pins)

**Keep a chat’s taste consistent.** Highlight a correction, choose **Remember for this chat…** and put it under **Do** or **Avoid**. [Chat context](docs/guide.md#chat-context) keeps earlier versions and shows shared BB memories and provider usage on separate tabs. You choose whether to include the saved preferences in new sessions.

Open **Thread context → Tasks** just below **Child threads** to see what the parent is working on, what’s blocked and what’s done. In a child, choose **This chat** to see its own checklist. On a phone, use **Chat tools → Tools → Tasks**.

A pulsing dot marks the step in progress. Select a linked title to open the ticket in **BB Tasks**. To save a new step, select **+**, check the board and chat, then choose **Add to BB Tasks**. [How plans and linked BB Tasks work](docs/guide.md#parent-tasks)

## Get a brief without leaving the chat

Choose **+ → Inline brief** or search for **GenUI** in BB’s command palette. **Review email** puts the ask, message and a copyable reply together. **Explore results** turns a tool result into a shortlist, comparison or chart. You can also compare screenshots, make a timecoded cut list and check which build went live. Each shortcut adds an editable request to your draft and keeps your mentions and attachments.

For automatic suggestions, enable **Suggest interactive MCP results** in Superpowers settings, or **Visual replies** in a bot’s rules. New sessions get the [Inline results skill](skills/inline-results/SKILL.md). Its [email layouts](skills/inline-results/references/email.md) work with Slashy and other mail tools. A suggestion stays in chat. After a save, the agent can show **Open in Slashy** for a verified draft link and **Copy draft** for the saved text. Neither button sends mail.

[![Read a workshop invitation and review a suggested, unsent reply using Generative UI.](screenshots/showcase/email.png)](screenshots/inline-email.png)

For inline cards, open **Settings → Plugins → Superpowers → Sidebar setup**. Review the optional [Generative UI](https://getbb.app/marketplace/genui) install from ComicBit or manage your existing copy. Under **Visual shortcuts**, save up to three requests in this browser. [See the shortcuts and setup guide](docs/guide.md#inline-briefs)

If your agents use apps with hundreds of tools, review the optional [CLI Manager](https://github.com/itsjustanks/bb-plugin-cli-manager) install in the same place. It turns an app’s MCP server into one command and asks you before anything risky runs. [What it does](docs/guide.md#cli-manager)

## Give each pin a job

[![The Studio assistant has the Project lead role and a purpose you can edit.](screenshots/showcase/bots.png)](docs/guide.md#give-a-pinned-chat-a-job)

Choose **Pin as bot** on a top-level chat. One primary shortcut stays above the tabs on desktop and scrolls with the list on phones. Its default label is **BB Bot**. Select its name to chat or its avatar for settings. Pin more chats to add specialists. **Team** lists them by name and role. Open **Org chart** to see each project’s orchestrator, its assistants and independent Personal bots. Expand a bot’s subthreads to open work it delegated.

Choose **Role** to set up an Ops Manager or Marketing Manager. Use **Briefing** to link specific chats for on-demand recaps. Each bot keeps its own rules and inbox. [Build a team](docs/guide.md#build-a-team)

Tap the bot’s name in the composer to check priorities, prepare a swarm, explore MCP Apps or choose a model. Switching providers prepares a new conversation in BB. Review the draft before sending.

The **Tasks** row appears when work needs you, is running or is queued. You can always open the checklist beside a bot in **Tools** or **Team**. Each running chat can show its current step. Open a checklist to see the plan and linked tickets, or check **Upcoming** for schedules. [Check a bot’s work](docs/guide.md#check-a-bots-work)

- **Purpose.** In **Bot settings → Rules**, turn on **Use bot rules**. Give your project lead a job, link related chats and choose which apps to prefer. Preview the instructions before saving.
- **Thread discovery.** Under **Find BB threads**, keep the linked chats or allow lookups in one project or all projects. Ask “Which chats need me, and what is each one for?” The directory looks up titles and status on demand. [What goes to the provider](docs/guide.md#what-enters-the-bots-context)
- **Bot email.** Add one optional **AgentMail API key** in **Settings → Plugins → Superpowers**. In each bot’s **Inbox → Bot email**, connect an existing address or review a new one. The bot can check recent mail on request. It cannot send through this integration. [Set up AgentMail](docs/guide.md#bot-email)
- **Memory and schedules.** See shared notes written from that chat and automations that target it.

Each bot has its own settings. Rules start off and apply at the next provider session. Saved briefs can reach the provider. App preferences grant no permissions.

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

[![Media Studio with a timecoded red pen mark, editable caption and motion keyframes.](screenshots/showcase/media.png)](screenshots/media-studio.png)

Open an MP4 from chat and select **Annotate**. Step to the frame, circle a caption with the red **Pen** and write “Move this above the controls.” Select a comment marker and press **Loop** to replay the edit. On a phone, expand the frame and pinch to zoom.

**Show exactly where the caption should go.** Open **Studio** in the viewer, choose a colour and font, then drag the caption inside the safe area. Set two keyframes to preview a move. **Add as comment** records the position and style at the playhead. **Export** downloads a clean or marked PNG. Save a preset to reuse the look on the next cut. [Media Studio guide](docs/guide.md#media-studio)

**Add to chat** puts open comments, timecodes and positions in your existing draft. Select **Attach drawing** to include a JPEG of the pen marks. You decide when to send it.

**Hand the cut to your agent.** Send the review with a request like “Apply these notes to a new cut. Keep the original and show me where each change landed.” The bundled [Media Studio skill](skills/media-studio/SKILL.md) guides the agent through shot selection, typography, motion, audio and render checks. It works with your existing production tools, including HyperFrames and FFmpeg when available.

**Got another cut?** Keep both files. Open the new one in the same chat, choose **Compare** and drag the divider. If the editor trimmed the intro, line up one comment and choose **Align all**. Mark the changes you like **Fixed**, then choose **Add open to chat**. Only the remaining edits go into the draft, with their new times. [Compare revisions](docs/guide.md#compare-revisions)

For a screenshot, use **Annotate** in the file preview or **Annotate image** in a message’s menu. [Supported previews and shortcuts](docs/guide.md#media-review)

## Keep the final cut handy

Choose **Pin output** on the reply that records a decision, or pin the file in **Chat tools → Tools → Files**. Open **Pinned outputs** in Thread context or Chat tools to jump back to the exact message or preview the file. Rename it “Approved cut” without changing the filename. [What a pin saves](docs/guide.md#pinned-outputs)

## Give Browser the chat area

On desktop, enable **Chat tools in desktop composer** under **Settings → Plugins → Superpowers → This device**. In an existing chat, open **Chat tools → Tools → Browser**.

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
| **Group only** | The newest chat opens from the shared row. Both BB titles and pins stay as they were. |
| **Replace** · default | A verified switch keeps the earlier title and pin position. Clear the checkbox before sending to group only. The earlier chat gets a provider label and loses its pin. |
| **Show separately** | Split the row again. Any title or pin changes you made stay in BB. |

[See a handoff and configure Replace](docs/guide.md#provider-switches)

## On a small screen

[![On mobile, Since your last visit shows the reply due and progress. A pinned bot asks which task to tackle first.](screenshots/showcase/mobile.png)](docs/guide.md#screen-layouts)

**Send work to a child.** Write in an existing chat. Open the arrow beside **Send**, or hold **Send** in a compact touch layout. Choose **Send as new subthread**. The child uses the selected model and reports back here. BB reuses the workspace for machine-based providers and passes a workspace hint to server-based providers. **Open** takes you to the new chat.

**Move a chat under another.** In **All**, hold its avatar, drag over the new parent and slide right. On desktop, hover for the grip. Check the indented preview, then choose **Move chat**. BB can notify the new parent and start a turn. A straight drag between pins still sorts them.

**Move a child out.** Expand its parent and drag the six dots beside the child to **Move to top level**. **Undo** restores the old relationship when it’s still safe. [Keyboard controls and eligibility](docs/guide.md#folders-and-pins)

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

## Choose your companions

Start with Superpowers on its own. Add the companion that fits the work you do. BB keeps each plugin’s settings and permissions separate.

| When you want to… | Pair Superpowers with |
| --- | --- |
| Revisit a dashboard or answer an interactive form | [Thread Pages](https://getbb.app/marketplace/thread-pages) by unifedev. Leave **Agent instructions** off if you only want pages on request. |
| Compare options, screenshots or email drafts in the conversation | [Generative UI](https://getbb.app/marketplace/genui) by ComicBit. Start with **+ → Inline brief**. |
| Include a saved summary above the composer | [Recap](https://getbb.app/marketplace/bb-recap) by MacHatter1. Set its display mode to **On demand** to avoid a second banner. |
| Find a suggested next reply in **Needs you** | [Composer Predictions](https://getbb.app/marketplace/composer-predictions) by MacHatter1. Superpowers checks whether a suggestion is ready. |
| Discover a command without loading the whole tool catalogue into a prompt | Our [CLI Manager](https://github.com/itsjustanks/bb-plugin-cli-manager). Review the connection before adding an app. |
| Track a checklist or keep a project preference | BB’s **Tasks** and **Memory**. Open **Tasks** or **Chat context** in the thread. |

Review each plugin before installation. Recap and Composer Predictions can use their own provider allowance. Opening the Superpowers index or summary never requests model generation.

## What stays in BB

Superpowers uses BB’s existing chats and provider accounts. It reads thread metadata for badges and checks the first request of a possible handoff. Your device stores layout switches, media reviews and Studio presets. BB holds chat histories, output references, chat pins and archives. [Data, permissions and switching back](docs/guide.md#data-and-switching-back)

Screenshots use fictional chats and services. The sidebar, bot, Artifacts and composer captures render installed Superpowers components with test data and BB styles. The MCP app example uses the official MCP Apps client.

## Development

To try the default branch, use `bb plugin install https://github.com/itsjustanks/bb-plugin-superpowers`.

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
