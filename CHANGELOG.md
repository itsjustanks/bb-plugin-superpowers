# Changelog

## 0.40.0

Review chat storage and manage threads from a touch screen.

- Swipe left on a sidebar chat to mark it read or unread, pin or unpin it, or review it for archive. Releasing the swipe never runs an action.
- Archive checks for activity and dependent chats before handing an eligible parent to BB. Child threads keep their existing review.
- Open **Storage** from a project or **Artifacts** to see BB’s working file measurements, report coverage and linked worktrees.
- Select **Measure history** inside a chat’s storage entry to count its event data. Pause and resume longer measurements. The result excludes database indexes, separate outputs and checkout files.

Storage uses BB’s existing data and makes no model calls. File sizes depend on BB’s optional Storage & Retention reports. Check your retention settings before archiving.

## 0.39.0

Follow delegated work from the chat where it started.

- Expand **Working on → Run** above the composer to see nested workers. Open any thread or fold a branch without losing track of decisions.
- In **Projects → Tasks → Delegated work**, switch between parents to see who’s working, waiting or ready for review. Collapsed branches in **Threads** keep a summary of outstanding work.
- Open **Team → Org chart** to see what each bot delegated. Recap links stay separate.
- Switch between **Inbox** and **Lanes** in **Live activity**. Compare active time over the last 30 minutes, filter by parent and open the chat that needs a decision.

These views use BB’s existing thread activity. They add no model calls and need no new credentials.

## 0.38.1

- The primary assistant fits in one sidebar row when idle. Select its name to chat, its avatar for settings or the phone to call.
- **Team** lists assistants by name and role, with a checklist, inbox and settings for each. For one assistant, use **Tools**. Turn on **Show team shortcuts** to keep up to two additional assistants visible on this device.
- The **Tasks** row appears when work needs attention, is running or is queued. Select a child’s title to jump directly to that chat.
- The menu makes room for larger text on narrow phones. Closing it restores keyboard focus to the button that opened it.

## 0.38.0

- Pin multiple assistants and open **Team** to see project orchestrators and independent bots together. Give each bot a role, purpose and optional briefing sources.
- Choose **Make HTML preview the default** in Superpowers settings to open HTML and HTM reports as rendered pages across devices. Large reports include **Source** and **Refresh**. Close and reopen existing file tabs to use the new default.
- **Work so far** and thread activity sit closer to the composer and use BB’s Queue typography. Compact project headers leave more room for messages on narrow screens.

## 0.37.1

- “Working on” matches the native Queue label’s size, weight and line height, including changes to BB UI Scale.
- When activity is the only context control, the whole row is tappable and sits flush against Queue or the composer. Opening both lists on short screens leaves more room for the activity toggle.

## 0.37.0

- Busy project rows name the working thread. Choose the thread count for a grouped list, or use the chevron to expand the tree. Hover, focus or hold a subtitle for a preview.
- Open **Live activity** from **Activity** or **Needs you** to search across projects and check recent completions. Expand a result for a saved recap, current step and **Thread health**.
- **Needs you** separates decisions and failures. Drafts and suggested replies stay optional. In a project orchestrator, **Related** includes an inbox with links to the original threads and an **Add to draft** action.
- These views use BB activity and existing summaries. They never submit a reply, grant permission or start a model call.

## 0.36.0

- Above the composer, see the current step or a thread name. Expand the row to see providers, elapsed time, and background work. On narrow screens a tap reveals more of the step.
- In the desktop sidebar, see the selected chat’s current step, activity in a folded child, and how long a thread has been running. The sidebar reuses the visible step and BB’s existing activity data.
- **Work so far** keeps earlier updates available and hides the empty waiting card during the first task.

## 0.35.0

- Open **Threads** above the composer to see related work, including children in another project. Switch to **All working** to find active threads across BB. Select a thread to open it.
- Search longer lists by thread or parent name. Your unsent draft stays in its original chat.
- The row uses BB’s live activity without extra model calls. Hide it under **This device → Reading and history**.
- With inline results enabled, Superpowers now guides agents to show screenshots and before/after comparisons directly in chat, including evidence from child threads.

## 0.34.0

- Use **Orchestrator** to return from another thread in the project. A nested thread keeps its parent shortcut when the parent is a different chat.
- The selected project stays highlighted when expanded. A ready suggested reply or saved draft appears on the orchestrator row.
- On touch devices, choose **All chats**, **Needs you** or **Activity** from one menu. Tap the count beside it to go straight to **Needs you**.
- **Optional follow-ups** starts open below questions and errors. Amber counts cover required items. A neutral count appears when only optional items remain.
- **Chats**, **Projects & pins** and **Bots** have smaller settings pages. Search still covers every page.

## 0.33.1

- Open AGENTS.md, DESIGN.md, README.md and SECURITY.md in **Context → Project guides**. Start with a blank page or an editable outline, jump to a heading and review the change before saving.
- Find settings by section or search. On narrow screens, use the section picker. Search opens matching device controls and restores your view when you clear it.
- New Claude Code and Claude Agent ACP workspace sessions receive a short AGENTS.md reminder, including child chats. Change it under **Agents**. The plugin leaves Claude’s native file settings alone.

## 0.33.0

- Keep the left sidebar open while browsing Overview on a touch tablet. The project fits beside it and follows its width. Phones keep the full-screen view.
- Expand subthreads and preview the last reply from **Threads**. Find work with the same avatars, status labels and chevrons as the sidebar.
- Enable **Name and guide project orchestrators** in Superpowers settings to name the chosen parent `<Project name> (Orchestrator)`. Confirmed **Replace** switches carry the role across providers. Check **Context sources** to see which thread receives guidance.
- Orchestrators and **Plan and delegate** prefer bounded agent loops. Verify the outcome, return concrete gaps to the same worker and check again. The plugin starts no work in the background and leaves the model and service tier alone.

## 0.32.0

- Open **Overview**, **Threads** and other project views full screen on phones and small touch tablets. Tap **Chat** to return to the same conversation and composer. Desktop keeps its side panel.
- Swipe the padded tabs or open **Project shortcuts**. Subtle edge shadows show where there’s more to scroll. The mobile sidebar groups project counts with their arrows and gives thread titles more room.
- Review **Needs attention** and follow a blocker to its thread. When a worker finishes, review a suggested update from existing BB activity and saved recaps. Only you can save the update. No additional model calls or prompt text.
- Use the compact header and collapsible chat rail on supported touch layouts. Closing the right panel restores the sidebar unless you changed it yourself.

## 0.31.0

- Open the conversation first on phones and small touch tablets. In narrow project panels, switch views from one menu or expand the project and return to the original chat.
- See **Project orchestrator** with the chat’s actual title. Choose another parent without renaming a conversation. The separate favourite child setting stays the same.
- Browse existing references in **Knowledge**, inspect BB’s workspace instructions alongside the root guide in **Context**, and find project skills by origin. **Context sources** reports whether Superpowers offers shared agreements to agents.
- Keep open edits attached to their checkout across orchestrator changes. Preserve unfinished forms when hiding the same BB tab and keep a confirmed skill save when switching sections.
- Restore a pending file review for the same chat and checkout when folding or unfolding. The preview expires after two minutes and still needs your confirmation to upload.

## 0.30.0

- Give independent work to BB subthreads with **Agent swarm**. Plan first or draft a delegation request that reserves a reviewer. The current chat stays in charge. Nothing starts when you open the panel.
- Choose a compatible provider for a worker in a verified workspace. Repeated requests can open the existing subthread. Uncertain launches stay protected against duplicate starts.
- Open **+** on projects and chats, record a status update and organize an existing conversation under another project with **Move in sidebar**. Its original checkout and permissions stay intact.
- Save a first task without setting up a board by hand. Switch between a list and a board. Review the built-in Tasks or Memory plugin before installing or enabling it.
- Drop knowledge files, edit project guides visually, check proposed changes and preview files in BB. Inspect context and MCP access by scope. Add Do’s and Don’ts as individual rules.
- Keep one primary bot above the list, with other bots in the tray. The bot menu includes check-ins, app connections, delegation and model selection.

## 0.29.0

- New installations start with parent threads. Switch views per device, find every project from the Projects menu and open project tools from any parent. Projects mode puts the main chat on the project row and shows an arrow when there is more to see.
- Overview shows recent work on request. Chats brings together conversations, archives and storage. Phone navigation starts in Chat and adds a direct view menu. Settings group related controls and show the installed version.
- Start a separate chat or delegate to a child. Tasks includes subthread progress, provider activity on request and reviewed launch recovery. A hidden form reports the result without interrupting another tab.
- Rename projects, label their purpose and take private notes. Manage permissions, skills, files, working agreements and knowledge from the project. Bot directory searches respect each bot’s existing access.
- Continue a conversation in the same or another project with a reviewed draft. The original history stays in place. Existing drafts keep their contents and destination.

## 0.28.1

- Existing provider replacements can predate project leads. These switches now load without a saved timestamp, so project names, lead menus and mobile tabs work with older chat histories.

## 0.28.0

- A project name opens its lead chat. Choose a parent in the sidebar or project overview. Confirmed provider replacements pass the role on. Projects without an active chat open an unsent draft.
- Open **Project tools** beside a parent chat. Phones open in **Chat** with a scrollable strip of project tabs. Return to the conversation with your draft intact.
- Write a task on a linked BB Tasks board, or create a board for the project. **Delegate** lets you choose a parent, model and workspace. Only **Start subthread** runs an agent.
- Browse folders and project skills under **Context**. Read and edit the selected checkout’s existing `AGENTS.md`, `README.md` and manageable skills. Saves check the file revision.
- **Draft a project check-in** previews a short request and appends up to five selected chat mentions. You decide when to send it.

## 0.27.0

Open a project directly from the BB sidebar. Click its name to see the whole project or use the arrow to browse parent chats and their subthreads in place.

- **Pins stay in their projects** by default. Turn on **Show pinned chats above projects** to keep them together at the top.
- **Overview** filters active chats by attention, work in progress or pins. Find subthreads even when the parent is collapsed. Open archived chats separately.
- **Tasks** opens linked BB Tasks and shows individual chat checklists. **Artifacts** and **Storage** keep saved work and cached size readings scoped to the project.
- **MCPs** lets the owner review a connection change for the selected project. Other projects, global defaults and chat overrides keep their settings. Personal offers per-chat inspection.

Choose **Settings → Plugins → Superpowers → Projects → Project channels** if you have an existing layout. New installations start there.

## 0.26.0

- Keep pins at the top and collapse chats by project in **All** and custom folders. New installs start with **Projects → List headers**. Saved choices still apply. Loading more chats extends the list without reshuffling earlier groups.
- Open a custom folder from the sidebar to see its chats, decisions and work in progress. Drop chats onto a folder or choose **Add chats** to file several together. Their workspaces and parent chats stay put.
- Save a short **Folder brief**. It stays private until you choose to share it with individual members or explicitly selected projects. Eligible chats receive the brief when BB builds their next provider session.
- **Needs you** counts decisions and errors. Drafts and suggested replies appear under **Optional follow-ups**.
- Subthread drag handles appear on hover or keyboard focus. On touchscreens, hold the avatar to drag. Desktop **Work so far** uses smaller text.

## 0.25.0

- Drag a chat’s avatar over a new parent and move right. A preview shows the new tree before **Move chat** applies it. Use a long press on phones or Space and the arrow keys on a keyboard. Vertical drags between pins still reorder.
- Browse **Artifacts** as tiles or a list. **Storage** shows the latest available BB size reports and lets you pin a file by reference. **Handoff** in a chat prepares a short, copyable summary on demand.
- Phones use **Since your last visit** and **Recent activity** for catch-up. Desktop keeps **Work so far**. A soft outline highlights the active composer.
- Pinned bots with rules and visual replies enabled can ask for task preferences in a short, skippable form.
- **Replace** starts checked for verified provider switches on new setups. An explicit off setting still wins.

## 0.24.1

- Read **Work so far** in a compact card above the composer. Expand it for the summary and live step. **Source messages** opens the original request and reply links separately.
- Use **Artifacts** in the composer, chat tab and main menu. New page requests use `artifacts/`. Existing pages, drafts and saved tab preferences still work.

## 0.24.0

- Open **+ → Artefacts** in an existing chat for its pages and pinned files or messages. Use **Artefacts** in BB’s main menu to search across chats and projects. Archived chats have their own filter.
- Draft a request for a dashboard in an eligible workspace chat. The optional Thread Pages plugin hosts interactive documents. Superpowers opens a page only when you select it.
- Expand **Work so far** above the composer for recent updates, the original messages, a live plan step when available and an optional saved Recap.
- See unsent drafts and ready Composer Predictions in **Needs you → Optional follow-ups**, below questions and errors. Nothing is accepted or sent automatically.
- Drag regular pins in **A–Z** order. Only the ones you place get a saved position. Choose **Return to A–Z** on a pin to release it. BB’s manual order is still available.

## 0.23.1

- Cleaner labels in the marketplace pictures. Nothing in the plugin itself changed.

## 0.23.0

- Keep **Do** and **Avoid** notes for each chat. Select text in a message and choose **Remember for this chat…** to review the wording before saving. Including notes in new sessions of that chat is optional and off by default.
- Open **Chat context** to revisit earlier notes, inspect BB Memory summaries and follow changes in context usage when your provider reports it.
- Open **Tasks** on a pinned bot to find decisions waiting for you, follow active work and see upcoming schedules.
- Switch **View options → Pinned chats** to **Manual** to drag pins into place or move them with the keyboard. **A–Z** keeps your manual order for later. Arrange bots separately in **Bots and inbox → Reorder bots**.
- Use the six-dot grip beside a child chat to move it to the top level. **Undo** returns it to its parent.

## 0.22.0

- Keep the first visible bot above the desktop chat list. Extra bots and their children share a scrollable area. On phones the bot still scrolls away.
- Give each pinned bot its own optional AgentMail inbox. Enter a key once under **Settings → Plugins → Superpowers**. Review each connection or creation separately and check recent mail on request. Incoming email never starts a turn.
- In a pinned bot’s **Rules**, choose whether it can find other threads in this project or across projects. The directory looks up titles and status on demand.
- Get an occasional suggestion to send a related task to a subthread or start a new chat for a change of subject. The check runs on this device. **Keep here** leaves the draft in place.
- Explore the new screenshot gallery and quick start. The [guide](docs/guide.md) covers setup, permissions and how to disconnect a mailbox.

## 0.21.0

- Choose **Send as new subthread** from the arrow beside **Send**, or hold **Send** on a phone. The child receives the draft, attachments, mentions and selected model. You stay in the parent and get the child’s report there.
- Hold a child in the sidebar and drag it to **Move to top level**. The chat keeps its history. **Undo** restores the parent. The child menu offers the same move.
- Open compatible, self-contained MCP Apps through a connection already enabled for this chat in BB. Review each tool call. On supported Composio connections, search for tools and add a match to your draft without running it.
- Open a confirmed Slashy email draft from the chat card when the result supplies a matching editor link. Copying the draft leaves the message unsent.
- Keep bot call controls above the phone keyboard, improve lock screen notification instructions and make browser controls easier to use with larger text and a keyboard.
- Review and install the optional [CLI Manager](https://github.com/itsjustanks/bb-plugin-cli-manager) companion from Sidebar setup. It turns an app’s MCP server into one command and asks you before anything that may cost money, contact people or change something. Existing copies and disabled settings stay in place.

## 0.20.1

- The Marketplace overview now starts with a checkout example and three steps to enable the sidebar.
- The README and guide show how to find a waiting child chat, request a progress update and open browser controls on desktop.
- This update changes the listing and documentation only. Existing chats, settings and controls stay the same.

## 0.20.0

- Choose a browser in Chat tools without moving the chat. A trusted test can use BB’s headless browser on the chat machine, even with every other machine offline.
- Inspect browser availability on demand with `bb superpowers browser-status`. Watch an active BB Browser Automation session, pause its preview or confirm Stop for that session.
- Review an agent’s proposed click or public text entry in the current turn. BB’s own browser approvals still apply.
- In BB Desktop, learn named clicks and preview each target before replay. Save a workflow on this device for this chat and site. Replay requires no model calls.
- Interrupt a bot’s spoken reply to dictate a follow-up. Review the transcript before sending, even after a hands-free call.

## 0.19.1

- Show assigned roles, login page availability and successful sign-in as separate checks in chat.
- Keep login and draft links out of routine reviews unless requested. Flag missing email text and distinguish suggested replies from saved drafts.

## 0.19.0

- Review and install ComicBit’s optional Generative UI companion from Sidebar setup. Existing copies and disabled settings stay in place.
- Review Slashy email and explore tool results in chat. The optional Inline results skill includes six GenUI layouts for mail, inbox triage, priorities, decisions, trends and progress.
- Draft an email review, results card, screenshot comparison, timecoded cut list or release check from Inline brief or the command palette. Save up to three personal requests in this browser.
- Keep Inline brief usable when reopening the mobile drawer in the same chat.

## 0.18.0

- Keep a chat's media review open across desktop and mobile layouts. Preserve the player, playhead, annotations and unsent caption. Check the selected tab and original preview before adding feedback to a draft.
- Offer a contextual Media Studio skill for shot direction, editing, annotations, HyperFrames, FFmpeg, render checks and temporary worker cleanup. Turn it off in Superpowers settings.

## 0.17.0

- Step through a video one frame at a time, jump to a comment marker or loop a short section around an edit. Auto estimates the frame rate during playback. Choose a rate in **Studio → Motion** to override it.
- Try a caption on an image or video. Choose a palette, typeface and position, then drag it into place. Keyframes can animate position, size and opacity. **Add as comment** captures the suggestion at the current time.
- Toggle the red pen, markers, caption and 10% safe area independently. Download a clean or marked PNG and reuse a look with a local preset. All the new controls live inside **Annotate**.
- Mark comments fixed on the current cut and reopen them later. Copying notes and adding feedback to chat now include only open edits. Revision comparisons keep their own decisions.

## 0.16.0

- Reopen a saved media review, wipe between two images or video cuts, and adjust timing for one comment or the whole cut. Mark fixes for each revision and add only open edits to your draft. Reviews stay on the current device.
- Expand a child’s branch details in Thread context or the header’s child picker. See local changes alongside the matching GitHub pull request, checks and review. Archive rules stay the same.
- Pin a settled message or a file to its chat. Open, rename or unpin it in Thread context or Chat tools. Pins store references, so the sidebar stays clear and files stay in place.
- Fix browsing files before entering a search term in Chat tools.

## 0.15.0

- Draw in red on images and paused video frames. Undo or redo individual strokes, pinch to zoom and pan, or expand the media for precision. Saved drawings stay with their original frame.
- Add notes and positions to a BB draft. Select **Attach drawing** to include a single JPEG with up to six marked frames. The original stays unchanged.
- Give the preview more space on phones. Open saved notes on demand, return to the editor with one tap and use a shorter Chat tools drawer on small screens.

## 0.14.0

- Open BB Browser across the chat area by default on desktop. **Back to chat** keeps the tab open. **Close browser tab** closes just that tab. Change the default under **This device**.
- Annotate a local image or video in BB’s preview. Tap a point or drag a box, save timecoded comments and add them to the current draft. BB-hosted pictures in a message also have an **Annotate image** menu action.
- Include the child work stylesheet in the source package.

## 0.13.0

- See local Git merge status and edits in **Child threads**. Hover or use the keyboard to review one child for archive. Touch users get the same action from the header count.
- Review a clean, merged BB worktree individually. The dialog flags holds, other users of the checkout and BB’s retention policy. It checks the branch again at confirmation. Separate worktrees stay out of bulk archive.
- Keep local drafts and unconfirmed archive results protected during review.

## 0.12.1

- Comfortable chat rows use the same title size on desktop and phone, with more room between conversations. Moving a timestamp below the title keeps both lines evenly spaced. Compact stays on one line.

## 0.12.0

- Check phone registration from a bot call or Superpowers settings. A confirmed test sends a generic alert to all enabled devices.
- Open a call, check a callback or request a brief directly from a pinned bot’s composer. Hide these shortcuts on individual devices in Superpowers settings.
- Search and Back to top share the sticky sidebar tabs. Comfortable desktop rows use the smaller title size and keep their second line.

## 0.11.0

- Choose **Call me when done** during a bot’s current run. Answer in BB to hear the reply, or let it go to **Voicemail** after 30 seconds.
- Read the short notes, play them with a local device voice, or open the original message. Superpowers keeps up to three message references per bot for seven days.
- Opt in to one additional device alert for a callback. Reply text stays out of notifications.

## 0.10.2

- Calls now work when an idle bot has posts scheduled for later. The call panel explains busy chats, approvals and queued work separately.

## 0.10.1

- **Show more** keeps newly revealed checklist steps and ticket links in view on short screens. Keyboard users land on the first new action.

## 0.10.0

- Use BB’s per-device **UI Scale** for chat labels, task rows and menus. The old **Larger chat text** switch no longer changes the list or settings preview. Superpowers leaves the composer font to BB.
- Open a linked BB Task by selecting its title. Select **+** on a checklist step, check the destination, then choose **Add to BB Tasks** to create a ticket and link it to the selected chat.
- A pulsing dot marks work in progress. It stays still with reduced motion or when the chat stops.
- Retry an interrupted link without creating a second task. Saved steps reopen the original ticket across turns, including tickets beyond the first board page.

## 0.9.0

- Follow the parent’s plan under **Thread context → Tasks** or in **Chat tools**. Switch to **This chat** for a child’s own checklist.
- See tickets attached to the selected chat in BB Tasks. Agents without a native plan can share steps with `bb superpowers plan`. Turn on **Ask agents for progress** to suggest it in fresh parent sessions.
- Use **Larger chat text** on one device. Sidebar rows, folder controls and chat tools adapt to BB’s UI Scale on folded and wide screens.

## 0.8.0

- Reach the waiting child from **Needs you**. Keep working, queued and unread chats in **Activity** and folders under **View options**.
- Open **Bots and inbox** for pinned chats, pending items, rules, app preferences, memory summaries and schedules.
- Catch up with **Since your last visit**, including links to available evidence and saved recaps.
- Use **Chat tools** for files, thread mentions, voice notes, MCP connections, inline briefs and recent activity. Desktop search still opens on Messages.
- Preview Adaptive, Comfortable and Compact layouts, check optional plugins during setup and reset one device.
- Switch children from the phone drawer or a wide header. Keep keyboard focus on return and touch targets usable with larger text.
- Open self-contained MCP Apps and legacy HTML previews in assistant replies. Choose **Draft interactive view** on a finished reply. Discover public app tools through BB Gateway, review calls and text drafts, and filter offline agent summaries. See [support and limits](docs/mcp-apps.md).

## 0.7.0

- Keep one main bot at the top of the sidebar. Expand it to reach its subthreads and other bots. Saved pins, settings, inboxes and chat relationships stay in place.
- Talk to a bot from its row. Review a transcript before sending or choose hands-free for this call. BB handles transcription. Devices with a local voice can read a short reply aloud.
- On small touch screens the settings gear sits on the bot avatar, leaving more space for the name.

## 0.6.1

- The sidebar, chat menus and settings now call these shortcuts **Bots**. Saved names, profiles, roles, pins and webhook addresses stay the same.

## 0.6.0

- Pin multiple assistants. One keeps its full row. Two or more use a three-column grid, with **Manage** for individual settings and child chats. Existing shortcuts and BB pins keep their order.
- Give a pinned assistant an optional signed webhook inbox. Read pending references on demand, rotate the key or disconnect the sender. Receiving events starts no model turn.
- Browse user MCP servers by machine and provider. Filter an assistant’s apps by BB, user or project scope.

## 0.5.1

- Fixed sideways scrolling of the whole chat list when folders outside the visible strip had activity. Scrolling down to reveal **Back to top** now preserves a swipe to other folders.
- Choose **+ → Inline brief** or use the command palette to draft a catch-up, decision, evidence review or update. Send it to the current chat when ready. No automatic page creation or extra agent.
- Added an assistant icon and used BB’s built-in icons for history and brief actions.

## 0.5.0

- Choose **Pin as assistant** for the shortcut, or open **Assistant settings** on another pin. Each can have its own purpose, role, app preferences and briefing.
- **Use focused setup** combines concise answers, optional Generative UI cards and this chat’s saved recap on demand. Check companion availability in Sidebar setup.
- Link up to four related chats for status and short BB Recap summaries. Rules apply to the selected chat when BB next starts a provider session.
- Fixed repeated history loading on BB 0.52.0 when the timeline has an image preview wrapper, including text-only chats. Upward scrolling and failed-page retries remain available.

## 0.4.4

- **Load older messages on scroll** keeps BB 0.52.0 from repeatedly fetching and dropping the same page while you follow the latest reply. Scroll up for history, including when a short turn fits on one screen. BB still handles message links, loading feedback and retries. Turn this off under **Settings → Plugins → Superpowers → This device** to restore standard prefetching.

## 0.4.3

- The stock `@` picker, draft mentions and references in messages show the thread’s provider and its open, pinned or archived state. Badges use thread IDs even when titles match.
- Narrow menus put project and relationship details below the name. Turn badges off under **This device**.

## 0.4.2

- **Sessions → Replace** previews the two titles and the pin transfer before applying a provider switch to an existing group.
- Enable **Replace on provider switch** to carry the chat name and pinned position into the next provider. Clear the checkbox above the composer to keep both names and pins for one switch.
- Both histories stay available. Superpowers checks the pair again before changing it and leaves ambiguous handoffs for review.

## 0.4.1

- Smaller folder pills and Chat tools tabs keep 44 px touch targets. Narrow touch screens use smaller avatars for both the assistant and chats.
- On desktop, choose one-line navigation and a message and panel picker independently in **This device**. Both are off by default.
- Tighter sidebar rows keep the selected chat and child count together. Keyboard focus reveals hidden folders, and inline rename keeps the original row height.

## 0.4.0

- Sidebar setup shows the current thread list and navigation choices, explains how to enable child expansion and opens BB’s Appearance settings.
- Narrow drawers give titles more space and follow BB’s device scale. Status takes priority over timestamps when space is tight. Selecting a folder or moving focus by keyboard brings its tab into view.
- Archive review names an unavailable Automations check and leaves the affected chat open. A linked chat can be reviewed again once BB confirms every linked peer is archived.
- Looking up a provider link leaves stored links unchanged. New provider handoffs still group when enabled.
- The source package includes setup, privacy and recovery notes, third-party credits and examples using fictional chats.
