# Superpowers user guide

- **Project navigation** · [Project channels](#project-channels) · [Folder homes and briefs](#folder-homes) · [Pin placement](#folders-and-pins) · [Work so far](#work-so-far)
- **Set up** · [Install](../README.md#install) · [First run](#first-run) · [Layouts](#screen-layouts) · [Privacy](#data-and-switching-back)
- **Follow work** · [Thread activity](#thread-activity) · [Find work](#find-work) · [Child chats](#child-chats) · [Tasks](#parent-tasks) · [Bots](#bots) · [Callbacks](#callbacks-and-voicemail)
- **Review results** · [Browser](#choose-a-browser) · [HTML reports](#html-reports) · [Media review](#media-review) · [Pinned outputs](#pinned-outputs) · [Inline briefs](#inline-briefs) · [MCP apps](mcp-apps.md)
- **Manage chats** · [Chat context](#chat-context) · [Mentions](#thread-mentions) · [Sessions](#provider-switches) · [History](#message-history) · [Archive](#archive-review)
- **Connect chats** · [Thread suggestions](#thread-suggestions) · [Find BB threads](#find-bb-threads) · [Bot email](#bot-email)

## First run

Install [Superpowers](../README.md#install) on the machine running BB. If you use a browser to connect to a remote BB server, install it once on the server. You can then choose different layout options on your phone and computer.

In **Settings → Plugins → Superpowers**, choose a section or search by name. Narrow panels use a section picker. **Chats** separates appearance, subthreads and providers. **Projects & pins** separates projects from folders. **Bots** separates shortcuts, email and phone settings. Search covers all pages. **This device** controls your sidebar preview, navigation, composer and reading preferences. Search opens matching sections. Press Escape to restore your place. **Agents** controls shared guidance for new sessions. **All settings** shows the entire form.

Open **Settings → Plugins → Superpowers → Setup → Sidebar setup**. Select **Open Appearance** to change either of BB’s two sidebar choices. Return to setup and select **Refresh** to check them.

| In Appearance | Choose Superpowers for |
| --- | --- |
| **Sidebar thread list** | The chat tree, folders, search and bot shortcut. |
| **Navigation** | The row of destinations above the chat list. Optional. |

On a phone or tablet, swipe left from the middle of a chat row. Tap an icon to mark it read or unread, pin or unpin it, or review it for archive. Tap outside to dismiss. Long press and the screen edge keep their usual controls.

Only eligible chats offer **Archive**. For an idle parent, Superpowers checks BB’s current status and whether archiving would affect another chat. Child rows use the existing child review. Save important files first. What happens to the files depends on BB’s retention settings.

For the layout in the [screenshots](../README.md), return to **Settings → Plugins → Superpowers**.

- Leave **Fold sub-agents into their parent chat** and **Expandable sub-agents** on to see the arrow beside a parent.
- Turn on **Main chats**, **Child chat providers** and **Search button**. Leave **Child thread bar** on for the controls in the conversation header.
- Under **This device**, turn on **Compact desktop navigation** and **Chat tools in desktop composer** if you want the desktop shortcuts.

If nothing changed, check which thread list you selected. BB displays one list at a time. Selecting a navigation provider alone leaves your previous thread list in place.

## Find work

Start in **All** for the whole tree. On mobile, tap **All chats** to switch views. When a count appears beside the picker, tap it to open **Needs you** directly. An attention row beneath a parent opens the child that needs a decision. The **Needs you** badge counts pending decisions and errors. The tab separates **Decisions** from **Failed work**. For up to six decisions, it checks whether BB is waiting on an approval or a question. It keeps the generic label if the type is unavailable. The project, parent and age help you identify the right conversation. **Activity** shows running, queued and unread work. Visible [custom folders](#folder-homes) appear just below the tabs. **View options** opens the full folder list. To keep the original folder strip instead, turn off **Needs you and Activity tabs** under **This device**.

**Optional follow-ups** starts open below decisions and errors. Tap its heading to collapse it. A neutral count appears when only follow-ups remain. Amber counts include decisions and errors only. A **Draft** is text or another unsent change BB has saved. A **Suggested reply** is a ready completion from [Composer Predictions](https://getbb.app/marketplace/composer-predictions). The chat can be idle in both cases. Open the row to review it. Superpowers never accepts, generates or sends a prediction.

The sidebar reads only the status of recent eligible predictions. It checks up to 24 chats at first and up to 96 when you open **Needs you**, prioritising the active chat. It skips muted chats, old suggestions and chats with queued work. Drafts take priority over predictions. A decision or error takes priority over both. Returning to the tab within 30 seconds reuses recent results for unchanged background chats. The active chat and pending suggestions can refresh sooner. These checks leave the decision count alone.

If work changed while you were away, select **Catch up** in the project row. On narrow screens the sparkles icon opens **Since your last visit**. Chats without a project row keep their own summary button. See what finished, the current step if available and which children need a decision. Follow the links to a reply, file or child chat. An older saved summary appears separately under **Earlier recap**. This view checks recent messages on demand and may miss older work. It never starts another agent. To check at other times, open **Chat tools → Tools → Recent activity**.

## Thread activity

The row above the composer names a running thread and counts additional work. When the open chat has an active plan, **Now** shows the current step. BB shows progress for provider plans. Superpowers shows the count for agent-reported checklists. **Blocked** marks a step waiting on a dependency. If other controls share the row, expand the count to see details.

Open the row on a phone or desktop. **Related** shows your project’s threads and their children, even when a child runs in a different project. **All working** shows live work across your visible projects. Pick a row to open that thread. Escape returns to the composer area.

Choose **Run** when a chat has visible workers. The tree includes nested subthreads and highlights branches that need review. The bar shows how many descendants are waiting for review, working, waiting to start or quiet. Idle chats can contain unfinished work. A thread can span many turns, so this view keeps its children together even if they started at different times.

Under **Tasks → Delegated work**, switch between parent chats to inspect their workers in this project. **Review provider agents** separately checks the recent activity BB recorded for the named chat. Under **Threads**, collapse a branch to see a summary of active work and outstanding decisions. Select that summary to expand the branch again.

**Team → Org chart** shows workers under the bot that delegated them. Open a worker to continue in its own chat. Saved recap links stay separate from assignments.

Each working thread counts once, even with several background agents. BB reports waiting, unstarted, idle and attention states separately. A duration next to **Working** measures time since BB marked that thread active. Long lists support search by thread title, parent title or provider.

The collapsed composer reads only the open chat’s live checklist. A visible row refreshes it when Superpowers receives a plan report and every 30 seconds while the chat is active. Other threads use BB’s sidebar metadata. No prompts, model calls or history scans are involved. Discussing a topic in a chat does not create a separate thread.

In the sidebar, a busy project names its active thread. A separate icon can mark an orchestrator draft or suggestion. Choose the count to open a grouped list of the threads under that project. The chevron expands the tree in place. Hover or keyboard-focus a row, or hold a subtitle or timestamp on touch, to read the provider, current step and saved recap where available. Escape or scrolling the list closes the preview.

**Live activity** in **Activity** and **Needs you** brings together visible, unmuted threads. Search by project, provider or title. The overview shows attention, working, waiting and recently completed threads. For recent completions, Superpowers checks the latest 12 eligible idle threads from the past 24 hours, reading up to 16 start and completion events per thread. Only a matching successful top-level turn counts. Interrupted work and unverified completions stay out of **Done**. The separate project list can show BB’s unread success marker without the time limit.

Use **Inbox** to review requests and open their parent chat from the preview. Switch to **Lanes** to compare active time in the last 30 minutes. A dot shows the current state. A bar extends back to the start of a confirmed active period, capped at the left edge. The elapsed label gives the full duration. Switching views keeps the search and filters.

Choose a result to open the chat, or expand its chevron for **Thread health**. BB supplies context usage on request. Unavailable readings stay unknown. At 80% usage you’ll see a handoff suggestion. After 30 minutes of continuous activity, a reminder invites you to check progress. **Review handoff** opens a separate editor and leaves the original chat intact.

In a project orchestrator, expand **Related** for the **Orchestrator inbox** when decisions, failures or ready suggestions are available. The inbox uses the same project and excludes private drafts. Choose the source thread to answer there. **Add to draft** appends a thread mention and a short review request to the orchestrator’s existing draft. It leaves the suggestion text, permissions and original message in the source chat. No automatic sends, approvals, new model calls or extra instructions. BB’s own child notifications continue to follow the parent settings.

The row stays hidden in a one-thread project without background agents or other active threads. Turn it off in **This device → Reading and history → Thread activity above the composer**.

## Work so far

On desktop, **Work so far** uses the same type as BB’s Queue and follows UI Scale. It shows a one-line preview above the composer. Select the card to read the full paragraph. While the agent is working, the expanded card also checks for a live plan step about every 15 seconds while visible. On compact touch screens the card stays off. Use **Since your last visit** or **Recent activity** instead. A subtle outline around the composer takes no extra space.

- **After a reply**, a current saved [Recap](https://getbb.app/marketplace/bb-recap) takes priority. Set Recap’s display mode to **On demand** if you see two banners.
- **Without a current recap**, Superpowers uses the agent’s words from message previews already loaded in this pane. It keeps up to three distinct updates, skips link galleries and short acknowledgements, and labels older work **Earlier**. The previews may omit parts of a long answer or chat.
- **Source messages** lets you check the latest request and jump to an original reply. If a reply has only a link or attachment, **No text preview** still takes you to it. **Back to summary** returns to the text. Escape closes the card and returns focus to its heading.

Superpowers never requests a new recap, loads the full transcript or inserts the summary into a model prompt. It leaves the draft untouched.

Turn it off in **Settings → Plugins → Superpowers → This device → Reading and history → Work so far above the desktop composer**. **Since your last visit** is a separate on-demand view.

<a id="artefacts"></a>

## Artifacts

### One chat

Choose **+ → Artifacts** in an existing chat to open its side tab. Open a pinned reply at the exact message, preview a pinned file with BB or select a page to open it inside the tab. **Back** returns to the same results. The arrow in the reader opens the original Thread Pages view.

To start a dashboard, enable [Thread Pages](https://getbb.app/marketplace/thread-pages) and choose **Draft a page request**. Add the purpose, data sources and what you want to do on the page. Send when ready. This button appends text to the current draft. It does not install anything, change permissions, publish a link or send the request.

Thread Pages creates pages for top-level chats with a workspace. Child chats, forks and chats without a workspace can still keep their own pins. Open the original chat to request a shared dashboard. For pages only when you ask, leave **Agent instructions** off in Thread Pages.

### Across chats

Open **Artifacts** from BB’s main menu or choose **All artifacts** in a chat tab. Switch between tiles and a list. Use **Pinned**, **Pages**, **Files** or **Messages** to narrow results. Filter by project or search for a title, filename or chat. Use **Archived chats** to browse retained outputs separately. Hidden chats are excluded. Viewing the index never resumes a chat. Files already removed by BB retention cannot be recovered here.

The index reads pin metadata in batches. It checks storage names for 16 chats at first, with at most two concurrent lookups. **Check more chats** brings in the next batch. Search by chat name to prioritise one you know. Open **Refresh** after a manual edit, a connection change or enabling Thread Pages. The index also rechecks a chat when BB reports a new answer. A partial result can mean an offline machine or a file list that hit the limit of 80 HTML matches.

### Storage and handoffs

Open **Storage** from a project’s section menu or from **Artifacts**. The working file subtotal covers only chats with a matching BB **Storage & Retention** report, up to 20 of the largest chats per machine. **Unmeasured** means there is no matching reading. Opening Storage never starts a disk scan. A linked Git worktree or project folder is listed separately. Several chats can share it.

Expand a chat and choose **Measure history** to count the UTF-8 bytes of its BB event data. The owner can pause and continue. The first pass stops after at most 10,000 events. New activity waits until **Measure again**. Commands are part of the history figure. Database indexes, separately stored outputs and working files are excluded, so the figure cannot predict disk savings. Only counts and sizes return to the view. Measurement uses no model calls.

1. Open one chat in **Storage** and select **Review files**. BB lists up to 120 file paths at a time. Search for a specific name to narrow the sample. Superpowers groups likely outputs by filename and hides other working files behind a disclosure. Review the contents in BB before deciding what to keep.
2. **Pin** adds a reference to the library. Save important originals outside temporary storage. Check **What happens on archive?** before archiving. BB’s retention policy can remove original files even if they are pinned.
3. Select **Prepare handoff** in the central Storage list or open **+ → Artifacts → Handoff** inside a chat. The note uses up to eight recent timeline segments and can include a running step or a current saved recap. Archived chats use only retained messages. Check any unfinished work and the source links before copying the note. It stays out of your draft and model context until you choose to use it.

Context compaction shortens what goes to a model. It leaves files on disk. **Draft a storage review** adds a read-only request to the current composer for you to edit or send. Superpowers never archives the chat, changes retention or deletes files through this view.

### Where pages live

Keep reusable documents in the owning chat’s BB storage. After `bb pages init`, respect a `SKIP` result and follow `bb pages guide`. Use the returned root and a name such as `artifacts/launch-dashboard.html`. A standalone named page works without an index. Preserve unrelated pages when you update it.

Superpowers recognises `index.html` and named HTML files directly inside `artifacts/` or `pages/`. Existing pages under `artefacts/` still open in place. Names start with a letter or number and can contain spaces, dots, underscores and hyphens. Other HTML files, uploads, partials and build reports outside these locations stay out of page discovery. You can still [pin a file explicitly](#pinned-outputs).

No page HTML or message body is read to fill the index. Only opening a page loads it through Thread Pages and its sandbox. Interactions such as submitting forms follow that plugin’s permissions and may start work in the original chat. **Back** exits the page, so save any changes first.

## Chat context

Open **Chat context** in the thread’s floating card, or **Chat tools → Tools → Chat context**. Every chat, including a child, has its own notes.

### Keep what worked

Highlight a sentence in a finished reply or your own message. Choose **Remember for this chat…**, add the selection to **Do** or **Avoid** and edit it before saving. **Open source message** returns to the highlighted message when it’s still available. For a broader review, **Ask what changed** puts a request in your draft. Send it when ready. The agent can propose a pair of notes for review. A suggestion alone changes nothing.

Use up to 400 characters per field. Leave out passwords, keys and confidential information. **Save notes** records your choices in Superpowers. **Use in draft** adds the saved preferences to the current composer for review.

**Include in new sessions of this chat** is off by default. With it on, Superpowers offers BB the current pair when BB prepares instructions for the same thread and project. Open **Session guidance** to inspect the text and the latest handoff since plugin startup. A running session may keep older instructions until it is rebuilt. An offer to BB cannot confirm what the model read. A separate provider handoff with a new thread ID has separate notes.

Review **Earlier versions** if a recommendation feels outdated. Choosing an earlier version copies the wording into the editor. Check the inclusion setting and save to use it again. **Clear notes and history** removes the saved pair and its history from Superpowers after confirmation. Existing messages and shared memories stay in BB.

### Check what could be influencing replies

- **Memory** shows summaries on demand. **Saved here** lists records whose source is this chat. Those same records also appear under their **Project** or **Global** scope. BB Memory decides which summaries go into its index and provides no per-session delivery receipt. The plugin never adds a second copy of that index.
- **Usage** shows the provider’s reported or estimated token count. A category snapshot can be older than that count and has its own timestamp and total. Memory files can include instruction files. Recent readings stop at changes in the reported session or window and skip nested work. Some providers expose only a total.
- Token growth alone cannot tell you whether an instruction has gone stale. Look for repeated corrections, compare versions and review the original reply before changing a preference.

## Parent tasks

Open **Thread context → Tasks** below **Child threads** or choose **Chat tools → Tools → Tasks**. A child opens on its direct parent’s list. Use **This chat** to switch to just that child. The lists stay separate.

**Current plan** shows the steps shared by the agent for this turn. Work in progress comes first, followed by failed or blocked steps, upcoming work and completed steps. Expand the first five to see up to 48. The count includes the whole plan. While the list is visible and the chat is running, Superpowers checks for updates every five seconds.

The dot beside an active step pulses while the chat runs. A linked ticket can also pulse when BB Tasks reports that the selected chat is working on it. Reduced motion keeps the dot still.

**Linked tasks** lists tickets attached to the selected chat on boards linked to this project. Select a title to open its detail view in BB Tasks. **Check more linked tasks** checks another 16 board entries. **Refresh tasks** starts over at the first page and picks up edits made on the board. You can follow a plan without installing Tasks.

### Save a checklist step

1. Select the step or its **+**. If several boards are linked to this project, choose one. If none are linked, open **BB Tasks** and link a board first.
2. Check the destination and initial status. In a child’s **Parent** view, the link goes to the parent. Switch to **This chat** to save a child’s own step.
3. Choose **Add to BB Tasks**. Superpowers copies the visible step title, sets its initial status and links the new ticket to that chat. It leaves descriptions and conversations out. Future plan updates leave the board status alone.

The ticket key beside the step opens the saved task. Superpowers remembers up to 128 recent saves per chat using IDs and fingerprints. Matching steps in a later turn can reopen the same ticket. Changing a step’s wording can make it a new step.

If a ticket was saved but the link failed, **Retry link** uses that ticket. If creation is unconfirmed, check the board before creating anything manually. Removing a verified link in Tasks keeps it removed.

If the agent hasn’t published a plan, the list can be empty. **Settings → Plugins → Superpowers → Agents → Ask agents for progress** asks agents in fresh top-level sessions to maintain a plan for multi-step work and start their final reply with verified progress, blockers and any next decision. It starts off and leaves child sessions, forks and bots with their own rules alone. Providers can still omit a plan.

For providers without native plans, an agent can replace its checklist from the active BB chat with a command like this one.

```sh
bb superpowers plan "done Check layout" "doing Test on phone" "blocked Await review" "todo Write notes"
```

Native plans take precedence. Each command replaces all reported steps for that turn. The plugin keeps up to 128 recent plan references or checklists in memory. **Last plan** shows what the plugin last saw for the latest turn. A step left in progress when a chat stops appears as **Unfinished**. Reloading the plugin clears that memory. Superpowers never builds a checklist from chat messages or shell history.

## Child chats

A parent can show **Needs you** because one of its children needs input. Select the number beside the parent to expand its branch. Selecting the parent’s title always opens the parent.

![A picker showing Payment retries, Receipt copy and Refund emails with their providers and current states](../screenshots/thread-picker.png)

- **Send as new subthread.** Open **Send options** in an existing chat. Use the arrow beside **Send** on desktop or hold **Send** for about a second on a compact touch screen. The child gets this draft, mentions, attachments, selected provider, model and permission mode. Machine-based agents reuse the same workspace, so concurrent edits affect the same files. For providers running on the BB server, BB passes the workspace as a hint. In a chat without a workspace, keep the current provider. New children have a fresh conversation. Mention the parent if the child needs its history. You stay here and receive the child's report. Choose **Open** on the confirmation to follow it.
- **Protect the draft.** BB needs an available workspace, a complete model selection and a sendable draft. Attach files stored in the current chat before sending them to a child. An edit during creation stays in the parent. If BB cannot confirm creation, check the child list before trying again.
- **Move to top level.** Expand a parent. Drag the six dots beside a child onto **Move to top level**. You can also click the dots or press Enter to review the move first. Holding the title for a moment starts the same drag. In a phone drawer, the target appears within reach above or below the row. Release outside or press Escape to cancel. A quick drag on the title keeps BB’s usual behavior. The child menu also offers **Make a separate chat**. Moving a chat removes its parent link and future reports to that parent. It keeps the same ID, conversation, children and workspace. Choose **Undo** to put it back. BB-owned lifecycle rows and grouped provider sessions cannot be moved this way.
- **Keep one conversation first.** With **Main chats** enabled, open the parent’s menu to choose, open or clear its main chat. An eligible child belongs directly to that parent, is visible and unarchived, and shares its project.
- **Find a sibling.** Select the count in the chat header. The picker offers a link back to the parent from a child, and a switcher on a leaf that has siblings. With six or more children, type a name, provider or status and press Enter. Opening this picker uses sidebar metadata. Archive checks run separately.
- **Use the keyboard.** Right Arrow expands a branch or enters it. Left Arrow collapses a branch or returns to the parent. Each branch keeps its own expanded state.
- **Search across folders.** Enable **Search button** and select the magnifier beside the folder tabs. Child matches include the parent’s name underneath. Escape clears the search and restores focus to the button.

### Thread suggestions

After a short pause in an ordinary chat, you may see a suggestion above the composer. It only appears when Superpowers has enough context for a guess.

| Example draft during a checkout review | What the button does |
| --- | --- |
| “While you’re at it, check the checkout flow on phones.” | **Send as subthread** starts a child that reports to this chat. |
| “New topic, plan a weekend trip in Wellington.” | **Send as new chat** starts a separate top-level conversation in the same project. |
| Either draft | **Keep here** dismisses the hint. Continue editing or use BB’s normal Send. |

The two send buttons start work immediately with your selected model and permissions. The new chat starts with your draft and can share the same checkout. It gets no copy of this conversation. If you edit while BB is creating the chat, the new draft stays put. If creation is uncertain, check the chat list before resending.

The hint uses English phrases and word overlap. After 800 ms it compares a single line of 26–800 characters with the chat title and up to four recent user previews BB already has open. It skips pinned bots, mentions, attachments and commands. It makes no model call, requests no older history and saves no prompt. Turn off **Suggest a separate thread** under **Settings → Plugins → Superpowers → This device** to hide the hint.

### Project channels

**Threads** is the starting view for new installations. In the sidebar, open **View options** to switch between **Threads** and **Projects** on this device. The project gear offers the same choice. BB keeps existing shared settings. Superpowers settings show the version and let you filter controls by topic.

**Projects** in the BB menu opens the directory. Search by project or orchestrator, filter by activity and open a project’s overview or chats. You can start planning in an empty project. Choose **New task**, **Add context** or **Start a chat**.

In the Projects sidebar, the project name opens its orchestrator. Threads shows each chat’s BB title. Expand a project when it has subthreads or other threads. The arrow leaves the current conversation in place. On desktop, hover or focus a project for **+** to start a new thread. Hover a thread to start a subthread. On touch screens, use **New thread** in the project or **New subthread** in the chat menu.

- **Choose a project orchestrator.** In **Overview**, the chat title appears in parentheses. Use **Change** or its chevron to pick another parent or return to **Automatic**. You can also right-click a parent and select **Use as project orchestrator**. This sets the project’s starting conversation. Provider choices and permissions stay the same. Titles stay unchanged by default. The separate **Main chats** feature chooses a favourite child under a parent.
- **Automatic** prefers an established pinned parent, then the oldest remaining parent. It gives ordinary conversations priority over forks, plugin-created chats and pinned bots. An unavailable choice falls back to the automatic suggestion.
- **Browse threads.** In **Threads**, search and filter, expand a parent with its chevron or preview the latest reply without leaving the project.
- **Switch providers.** A confirmed **Replace** carries the orchestrator role forward. Earlier sessions and their children remain reachable. The replacement history holds up to 400 links. A mention or a grouped chat alone never changes the orchestrator.
- **Ask for a check-in.** In a parent’s panel, choose **Draft a project check-in** and pick up to five chats. **Add to draft** appends BB mentions. Review and send the prompt when you want the agent to read those conversations and draft a status update. The response stays in chat.

**Name and guide project orchestrators** is a server setting, off by default. Turning it on applies the owner’s selection to existing and future standard projects. The chosen BB parent becomes `<Project name> (Orchestrator)`. Changing the selection restores the old parent’s saved title if it is still visible, eligible and unchanged. Editing a managed title yourself takes priority. Switching the setting off stops future management and guidance and leaves existing names in place. Personal, bots, child threads, forks, plugin-created chats and temporary fallbacks for missing selections are excluded.

Open **Context → Context sources** in the parent to check for **Orchestrator guidance**. Superpowers offers a short instruction at session setup, once the chat’s role is known. Existing sessions can retain earlier instructions. The guide points to project instructions, skills, tasks and related threads. It includes no chat history, knowledge files or memory contents. It asks the agent to set acceptance checks and work in bounded loops. A worker gets specific gaps to fix before the parent checks again. Stop on success, a blocker, no progress or the agreed limit. Small tasks stay local. Request delegation or an UltraCode-style swarm explicitly. No background model calls, model changes or tier upgrades are triggered by assigning the role.

Tap **Orchestrator** from another thread in the project to return to the current orchestrator. When a subthread belongs to a different parent, the child navigation bar also keeps the immediate parent available. The shortcut follows the selected orchestrator across confirmed provider replacements. With the child navigation bar disabled, use the project row in the sidebar.

On desktop, opening a project focuses **Project tools** beside the conversation. Every parent chat has access. Phones and touch screens up to 1,100 pixels wide open the chat first. Swipe the tabs or tap the **Project shortcuts** chevron to open a section. The view fills the phone screen. On touch tablets an expanded sidebar stays interactive and the project fits beside it. The tab row keeps Overview, Threads, Tasks, Context and Artifacts together. The view picker also lists Knowledge, Memory, Skills, Files and MCPs under **Resources**. Tap **Chat** or press Escape to return to the same thread. An unfinished status update stays available when you reopen the project in that conversation. Edge shadows mark additional content. The child count opens the child list and archive review. On touch screens between 768 and 1,100 pixels, the Superpowers sidebar temporarily narrows to an icon rail when the right panel crowds the conversation. Use **Show chats** to expand it or close the right panel to restore it. BB keeps your saved width. These layout adjustments depend on the BB 0.52 shell. If a control is missing or unfamiliar, Superpowers leaves it alone. In a narrow desktop layout the right panel switches to a single view picker. The diagonal arrow opens the full project page. Use **Chat** to return to the originating parent. Rotating or unfolding the device alone does not request a new panel.

- **Overview** shows the project’s current status. Choose **Set status** or **Update** to record a milestone, risk or blocker. While the note is empty, choose **Use a recent update** to start from a saved recap or reply in an idle project chat. Check the excerpt and stage before choosing **Save update**. The latest eight updates are private to the overview. Expand **Work so far** for summaries from up to three chats. Each update links to its source. Superpowers uses a recent recap or the last assistant reply without asking a model to generate another summary.
- **Needs attention** groups requests for input, failed sends, errors and unavailable hosts. Expand it to open the exact thread. When child activity stops, Overview can suggest an update from the last successful child turn in the past day. It checks BB’s completion events and uses a fresh saved recap if available, otherwise just the thread title. Blockers, active workers or a newer project update suppress the suggestion. Choose **Review** to edit it or dismiss it. Only **Save update** changes the status.
- **Threads** lists the orchestrator first, with its role shown under its title. Project thread counts exclude the orchestrator. **All** includes it so you can see its subthreads in place. Use the count and chevron to fold a branch at any depth. Tap the eye to preview a saved recap or the last reply without opening the chat or marking it read. Only the selected thread is requested. The preview also offers **Move in sidebar** for eligible parents and **Change orchestrator** when another parent is available. Use the filter beside search for **Needs you**, **Working** or **Pinned**. The archive and **Storage by chat** remain separate. BB’s Storage & Retention report covers up to 20 of the largest chats per machine. A subtotal covers only measurements BB has reported. [Storage details](#storage-and-handoffs)
- **Tasks** shows linked boards and groups BB subthreads by parent. Inspect provider activity on demand for the selected chat. The recent timeline can omit earlier provider work. A BB child chat can exist independently of a task.
- **Context** shows the selected checkout, guides, project name, description, chat purposes and saved notes. Expand **Context sources** for the server, project and chat settings. The working agreements status shows whether Superpowers is currently offering them for new sessions. BB does not expose the exact text loaded by each provider.
- **Knowledge** lists saved files above the upload area. If BB switches between a drawer and side panel, Superpowers can keep one pending file review in memory for two minutes. Reopen **Knowledge** in the same chat and checkout. Access and file limits are checked again. You still choose **Upload file** to save it.
- **Memory** separates private notes from shared agreements. **Skills** and **Files** use the selected checkout.
- **Artifacts** brings together saved pages and pinned outputs. Open an item at its source. You can include archived work.
- **MCPs** shows user and project connections, their defaults, project overrides and effective chat access where BB reports it. Choose **Set on**, **Set off** or **Inherit default** and review the change before applying it to a project. Explicit chat overrides stay in place. Use **Check a chat** to inspect one conversation. Provider configuration and credentials stay in BB’s MCP manager. Access alone doesn’t prove a connection is signed in.

Project access changes require the BB owner and MCP Gateway. If the gateway is disabled, open **Settings → Experiments**. Personal has per-chat inspection only. Manage credentials in BB.

#### Move a chat in the sidebar

Open a parent’s menu and choose **Move in sidebar**. Or start in the destination project with **Threads → Bring a thread**. Check the original project and destination, then confirm. You can use **Restore original** to put it back.

This preference groups the conversation under another project for you. BB still owns the original chat, files, instructions, permissions and provider session. The source label tells you which workspace an agent will use. To run work under a different project’s settings, continue with a handoff instead.

#### Continue a conversation in another project

Choose **Continue in a project…** from a chat menu or **Threads → Continue thread**. Select the source, choose the destination and edit the handoff. Use the same project to start fresh when a conversation is getting long. The orchestrator shows the provider’s context measurement when BB has one. From 80% it highlights the handoff option. This measures the model window, independent of the space used by files.

The handoff reads a bounded set of recent messages and fits in 2,400 characters. **Link the original chat** adds a BB mention. This is off by default when switching projects. Check the editable text for details you want to keep private. **Open draft** checks the source and destination and fills an empty New thread composer. If a draft already exists, it stays in its original project and you can copy the handoff. Review the destination, model and permissions before sending.

This creates a new conversation when you send. The original history, files, child chats and checkout stay in place. It does not archive the source, move a repository or change BB’s retention and automatic compaction settings. Use **Change** to make the new parent the orchestrator if you want.

#### Write a task and delegate it

1. In **Tasks**, select **New task** and start writing. If BB Tasks is missing or disabled, **Set up BB Tasks** lets you review the built-in plugin. Confirming an install or enable affects the whole server. You can cancel and open Plugins instead.
2. Enter a title and optionally add a description and priority. **Save task** creates a To do and connects a board on the first save. An existing single board is reused. Choose a destination when more than one is linked. **Board** groups loaded tasks by status. Open the title in BB Tasks to update a task. Saving starts no agent.
3. Choose **Delegate** on an open task. Check the parent and model. For Git checkouts, a new BB worktree starts at the committed branch when available. **Share parent checkout** lets the worker see local edits and change the same files.
4. Open **Instructions for the agent** to inspect what the worker receives. The list shows titles. Review loads the chosen description and includes it in the prompt up to 8,000 characters. Longer descriptions stay in BB Tasks for the agent to consult.
5. Select **Start subthread** once. The worker uses **Accept edits** and your provider allowance. BB reports back to the parent. Superpowers attaches the new child to the task and leaves status changes to BB Tasks.

A review expires after five minutes. If the reply is lost, a saved launch record blocks duplicate workers. Open the existing subthread when offered. **Release launch claim** appears only for eligible unconfirmed attempts after checks for workers and task links. Confirm that you checked the parent and board first. Releasing the record leaves existing links untouched and requires a new review before another launch.

For a child without a task, choose **Overview → New subthread** or use **+** on a chat row. BB can also offer this on a child that allows subthreads. The current parent is fixed in the side panel. The full project page uses the orchestrator. **New chat** opens an independent draft.

The model picker starts on the parent’s provider. In a verified workspace, choose another compatible provider for that worker. A chat without a workspace keeps its reviewed provider. Superpowers rechecks eligibility, model, effort and checkout before starting. When you repeat the same request, **Open subthread** lets you return to a verified worker. A deliberate change of provider can start a second worker after the first launch is confirmed. Uncertain launches stay blocked.

#### Agent swarm

Use this for independent work that benefits from a separate review. For a single focused job, start one subthread instead.

1. In an active parent chat, write your goal, then choose **+ → Agent swarm**. The command palette, the bot’s composer menu and **Project tools → Tasks → Plan with agents** in the current parent offer the same draft. An empty composer lets you write a goal in the panel.
2. **Plan only** asks the coordinator for a proposed split and acceptance checks. **Plan and delegate** requests up to two, three or four BB subthreads in total. One slot is reserved for review.
3. Add the request to your draft. Check the chosen chat, provider, mentions and files before sending. The panel itself starts no workers, makes no model calls and adds no standing instructions. Remove the request if you change your mind.
4. After you send, the current parent handles planning and integration. The brief asks it to use the host’s swarm skill if available, verify model support, prefer economical workers for routine execution, isolate concurrent edits in BB worktrees and seek independent review. It also asks for the models used, evidence and remaining gaps.

The worker count is an instruction to the coordinator. Provider access, costs and execution depend on your setup. A hard spending limit must be set with the provider. The request grants no additional permissions to change access or deploy. Check **Tasks → Delegated work** for BB child chats. Provider-internal agents appear separately when their activity is available.

#### Save project context

In **Context**, use the pencil beside a standard project to change its BB name. Its repository folder stays put. Personal keeps its name. Add a description for the project or select a chat to label its purpose. A bot with directory access can search these labels within its allowed scope. The directory returns metadata. Keep sensitive information out of labels.

- **Saved context** holds private project notes. Use **New context** to add a note. You choose what to put in a conversation.
- **Context sources** distinguishes server and user settings, project material and chat overrides. BB can report configuration without revealing an active provider’s exact prompt. Unknown sources stay labelled as such.
- **Knowledge** accepts dropped files or a file picker. Review UTF-8 text, Markdown, MDX, CSV or JSON before upload. Keep credentials out of reference files. Detection is best effort. Superpowers stores at most 16 files, 64 KiB each and 512 KiB total per project. Duplicate content is rejected.
- Highlight up to 1,200 characters or use **Select all** on a short file. Copy the selection or add it to the current chat’s draft. No automatic prompt injection, upload to the model or repository commit occurs.
- Remove a file after reviewing its name. If a project disappears, the owner can open **Projects → Review files from unlisted projects**. Superpowers checks BB’s project list again before confirmed removal. If it cannot establish which projects still exist, the files stay in place.

#### Manage project memory

In **Memory**, keep private notes and add Do’s and Don’ts one item at a time. Each list allows 400 characters in total. **Share agreements with all project chats** is optional. Only enabled agreements enter the project’s agent instructions. Earlier conversations may retain previous instructions.

Open **BB Memory** to inspect project entries, edit one or confirm forgetting it. If needed, **Set up BB Memory** offers a separate review before installing or enabling it server-wide. BB Memory can supply summaries to agents. Superpowers keeps its own notes and uploaded files private.

#### Check project instructions

Choose a checkout in **Context**. The side panel starts with the current parent’s checkout. An expanded page can use that parent while the full page opened from Projects defaults to the orchestrator. An open editor stays on its original checkout if the orchestrator changes. **.bb/AGENTS.md** shows BB’s project instructions for that workspace in a read-only view. BB may also inherit server-wide instructions. Check the branch before editing.

Under **Project guides**, choose **AGENTS.md** for instructions, **DESIGN.md** for UI conventions, **README.md** for setup or **SECURITY.md** for reporting policies. When the file is missing, start blank or choose **Start from outline**. The headings remain a draft until you review and select **Create file**. Use **Jump to heading** in the visual editor to reach a section without changing the document.

**Skills** groups project definitions BB reports in this checkout by origin (BB, shared or provider). Search larger lists by name, description, path or provider. Open one to read the text. **Edit** appears for skill definitions BB marks manageable.

**Visual** supports headings, text, lists, links, emphasis and inline code. Use **Source** for complex Markdown or larger documents. **Review changes** shows the proposed edit. **Save changes** writes to the selected checkout and leaves commits to you. Use UTF-8 text up to 128 KiB.

If BB can’t verify a checkout, the editor stays read-only. The server checks the file revision and checkout before and after an edit. BB cannot lock the branch for the entire save. If the result is uncertain, copy your edits, then inspect the file and current branch before trying again. Unsaved drafts live only in the current session.

#### Claude and AGENTS.md

**Settings → Plugins → Superpowers → Agents → Use AGENTS.md with Claude** is on by default. For Claude Code and Claude Agent ACP sessions with a workspace, Superpowers asks the agent to follow AGENTS.md alongside CLAUDE.md. This includes child chats and forks. The reminder adds no file contents, extra tools or model requests. **Context sources** shows the setting for eligible chats. It cannot confirm which instructions a model used.

For automatic loading in Claude Code, choose **Project instructions** in Claude’s `/config` and select both files. [Claude Code’s instructions guide](https://code.claude.com/docs/en/memory#choose-which-instruction-files-load) describes when one file takes precedence and how to check the loaded files with `/memory`. Superpowers never writes provider settings. DESIGN.md, README.md and SECURITY.md remain available on demand.

**Files** uses BB’s folder index. Open a folder, follow breadcrumbs or search within it. Large results may be partial. File previews use BB’s native panel where available, with an embedded preview as a fallback. Browsing adds nothing to a conversation or its instructions.

### Folder homes

Choose **View options → Edit folders → New folder** to create a custom folder. Its shortcut appears below **All**, **Needs you** and **Activity**. Scroll sideways for more folders. Select a shortcut to open its home and select it again to return to **All**. Hidden folders stay out of this strip.

A folder home groups chats across workspaces and shows how many need attention or are working. One chat can belong to several folders. Filing a chat keeps its project, parent, files and position among pins.

- **Drag a chat** by its avatar onto a folder shortcut, tab or rail icon. On touch screens, hold the avatar before moving it.
- **Add several chats** with **+** beside the folder name. Search by chat or project, check the rows and select **Add**. **By rule** means a filter already shows that chat. **Select current filter matches** lets you add those chats permanently, even if the filter stops matching. Review the selection before saving.
- **Edit membership** with the gear beside the folder name. You can remove chats, adjust filters and exclude individual chats.

Open **Folder brief** and write up to 400 characters. For example, “This release is for new customers. Keep the checkout accessible, and check the smallest phone layout before sign-off.” The note is private to the owner by default. Keep credentials out of it.

- Turn on **Share with chats added by hand** to include current and future manual additions, including drops. Each eligible chat gets the note in its own project. A filtered match or a child folded under a member does not inherit it automatically.
- A folder filtered only by BB projects also offers a separate switch for **all current and future chats** in the listed projects, including their subthreads. Excluded chats stay out. Adding another project requires fresh approval.
- When BB builds a new provider session, Superpowers supplies up to three distinct briefs, prioritising manual membership and then folder order. Existing chat preferences and your latest request take priority. No conversation history or files pass between chats. Running sessions keep the instructions they already received.
- Turn sharing off to keep a private note. Hide a folder to pause it, or delete its brief to remove the note. Removing a manual member ends its individual grant. Another explicit project or folder grant may still apply. Restoring a previous folder layout does not restore removed individual grants or deleted notes.

### Folders and pins

**Project channels** puts pinned chats first inside their own project in **All** and custom folders. To give them a single group above the projects, enable **Show pinned chats above projects** in Superpowers settings. Each chat appears once in the list. A project that has only pins or bot shortcuts still opens its home. Search spans projects. **Needs you** and **Activity** keep their own order.

Use **Projects → List headers** for simple headings with one pinned block, **Folders** for a tab or rail icon per project, or **Off** for a flat list. Use the gear beside the folders to edit the list. **Folder layout** offers tabs above the list or a rail to the left. There’s a separate layout choice for phones.

Start in **All** with search closed. Hover a chat to reveal the grip in place of the avatar. On a phone, hold the avatar briefly before dragging. You can still scroll normally from the title.

- **Reorder pins.** Drag straight up or down between two pinned chats. On the keyboard, focus a row, press Space, move with ↑ or ↓ and press Space again.
- **Move under another chat.** Drag over a top-level chat and move right until you see both titles indented together. If either chat is unpinned, hovering the destination already shows the nesting preview. On the keyboard, lift with Space, move with ↑ or ↓, press → and drop with Space. Press ← to return to sorting between pins or Escape to cancel.
- **Review the move.** Check the chat names and projects before choosing **Move chat**. Its children move with it. Each chat keeps its history and workspace. Thread Pages needs a top-level chat to serve active pages. BB can notify the new parent and start a turn. **Undo** can restore the original relationship while both chats are unchanged. It cannot recall a notification. Bots, grouped provider sessions, forks and plugin-managed chats are excluded from nesting.

- **A–Z** keeps the positions you choose. Other pins fill the gaps alphabetically as you add and rename chats. In the moved chat’s menu, choose **Return to A–Z** to release its position. Unpinning and pinning it again also starts fresh.
- **Manual** uses BB’s own pinned order. The two orders are independent. Change the mode in **View options → Pinned chats** or with **Alphabetical pins** in plugin settings.
- **Subthreads** use the existing indentation for their grip. Hover or focus a child to reveal it. Drag to **Move to top level**, hold the title on touch screens, or focus the grip and press Enter to review the move. The row menu also works. This moves the thread and its children. **Undo** returns it to its original parent when the move is still safe.

Bots have a [separate order](#bots). Unpinned chats keep their usual sort order.

**Child chat providers** labels each child with the provider it already uses.

<a id="assistant-shortcut"></a>

## Bots

In a pinned bot’s chat, open **Tasks** to see its work. Use **Brief** to choose an editable request or the phone button to open the call controls. The label reflects active work, a pending callback or new voicemail. These controls leave your draft intact. Other chats and child threads keep the normal composer. To hide this bar on one device, turn off **Call and brief shortcuts in bot chats** under **Superpowers → This device**.

Choose **Pin as bot** on a top-level chat. One primary shortcut, **BB Bot** by default, sits above the list. A custom nickname takes precedence. Select the name to open its chat. Select the avatar for settings or the phone to call. Use the arrow and count to reveal subthreads. **Tools** opens tasks, inbox and settings. With several bots the button reads **Team** and lists each assistant by name.

In the composer, select the bot’s name. **What needs me?** drafts a check-in. **MCP Apps** shows the connections this chat can see and can draft a setup request. **Agent swarm** prepares a plan or delegation request. **Model and provider** uses BB’s picker. Changing model within the same provider stays in the chat. A provider change prepares a handoff to a new chat. The original bot retains its inbox, rules, callbacks and connections.

Open **Team → Reorder**. Drag with the grips or use the arrows, then choose **Save order**. The first visible bot becomes primary. Shortcuts outside the current view keep their saved positions.

Superpowers keeps up to 36 bot shortcuts in the menu. Secondary bots remain available in their own projects. BB keeps each chat’s parent, history, rules, inbox and regular pin order. Changing the primary shortcut preserves the others. Any pinned top-level chat can have its own rules.

Give the chat a nickname, icon, color and second line. **Automatic** follows the chat’s existing color. Search finds the shortcut by nickname or actual BB title. Show it above every folder or just above All. It can open in a split on desktop and uses the current pane on small screens.

### Build a team

1. Open a top-level chat’s menu and choose **Pin as bot**. Repeat for each assistant. The first visible bot stays primary. For quick access to up to two more assistants on this device, turn on **Team → Show team shortcuts**.
2. Open **Team → Org chart**. With a single assistant, use **Tools → Org chart**. The chart groups assistants by their home project. **Personal** assistants work independently. Select an orchestrator to open its actual chat. A bot can also be its project’s orchestrator.
3. Choose **Role**. Try **Ops Manager** for deadlines and dependencies or **Marketing Manager** for campaigns and drafts. Edit the purpose and turn on **Use bot rules**, then save. The role applies when BB next starts that chat’s provider session. A saved role with rules off remains a draft.
4. Choose **Briefing** to link up to four chats. Filter by **Project orchestrators only** to connect a Personal bot to a project, for example. Review the selection and save with chat checks enabled. A link stays with that exact chat when an orchestrator changes.

The owner sees enabled **Recap link** entries in the chart. Opening the chart reads link IDs and visible chat metadata. Recaps load on demand. Grouping alone grants no access, sends no messages and starts no workers.

### Check a bot’s work

Select the checklist beside an assistant in **Tools** or **Team**, or open **Tasks** in its composer. The sidebar shows a **Tasks** row under the primary bot only when chats are waiting for you, running or queued. The count includes all three groups. A highlighted name goes straight to that chat. Minimal bot rows omit the extra strip.

- **Activity** groups this bot and its real subthreads in the same project. Select a title to open that chat or the checklist beside it to see its own plan. Up to three visible running rows preview their current step every 15 seconds. Closing the panel stops those checks.
- **Tasks** shows the selected chat’s plan and linked BB Tasks tickets. Switch chats using the selector. Saving a step still requires review.
- **Upcoming** shows schedules targeting the bot. Provider continuations keep their own tasks and do not gain access to another chat’s schedules.

On desktop, the first visible bot stays above the tabs as you scroll. An expanded bot group gets its own scroll area so you can still reach the chats below. In a phone drawer the bot scrolls away. Search and Archive use the available space for results.

**Remove bot shortcut** puts that chat back in the regular list. Removing a shortcut keeps its profile and rules. To stop using the instructions, turn off **Use bot rules** and save. Either action disconnects that bot’s email and webhook and clears its pending webhook references. Its mailbox remains in AgentMail. Other bots keep their settings and inboxes.

### Voice calls

<img src="../screenshots/call.png" width="290" alt="Call controls for the selected bot, with spoken replies on and hands-free off">

Use the phone on the bot’s row to talk in its existing BB chat. A call takes turns. It works inside BB without a phone number, phone carrier or separate voice account.

Messages scheduled for later can stay in the queue during a call. Work that is ready to run, pending approvals and an active turn block a new call. The panel checks again before sending and keeps the draft if the bot becomes busy.

1. Choose a bot and check the name and provider. Opening the panel checks BB’s transcription setting and the chat’s status. The microphone stays off until **Start call**.
2. Allow microphone access and speak. Choose **Finish** to review the transcript, edit it and choose **Send**. **Discard** drops the draft. Each recording lasts up to a minute.
3. The microphone stops before transcription. The original chat handles each sent message with its existing account, tools and permissions. A queued message stays in BB. Check the chat if delivery is uncertain. Superpowers never retries it automatically.
4. A device voice can read a short excerpt from the matching reply. Switch off **Read replies aloud** for text or use **Stop audio**. Use **Play** if the browser blocks automatic playback. The complete response, links, code and cards remain in the chat.

**Hands-free** starts off for every call. It requires local playback and pause detection. Turn it on in a quiet place where it’s safe to send speech without reviewing it. Background voices can count as speech. After a pause of about 1.5 seconds, the bot receives the transcript. The mic reopens only after a successful spoken reply to a short turn. Tapping **Finish** always goes to review, even with hands-free on.

During playback, choose **Interrupt & talk** to stop reading aloud and start a new recording. The previous answer stays in chat. This switches off hands-free sending. Tap **Finish**, check the new words and decide whether to send them. If the microphone is unavailable, continue in chat.

**Mute** discards the current recording. Leaving the page pauses a live call. Switching threads or choosing **End call** closes it. Work already submitted continues in BB. If a bot is busy, needs a decision, or takes too long to answer, continue in the chat.

### Callbacks and voicemail

Open the phone button on a working bot, or stay in the call after sending a voice message. Choose **Call me when done**. You can leave BB. The bot continues its current run in the same chat. This starts no new model turn. To stop waiting, reopen the phone button and choose **Cancel callback**.

When the reply is ready, BB shows a silent incoming call for 30 seconds. **Answer** opens short notes and tries to play them using a local voice. It never turns on the microphone. Use **Play** if the browser requires another tap. Without a local voice the notes still work. Playback stops when you close the player or hide the window.

Choose **Voicemail** or let the call time out. Look for a dot on the bot’s phone button. **Read notes** opens the reply silently and marks it read. **Open chat** jumps to the full message when available. If the run stopped, was edited or no longer has a verifiable reply, check the chat. Superpowers never substitutes a newer answer.

**Also notify my devices** is off by default. It requests one extra generic alert from BB’s Push Notifications plugin, even for muted chats. It includes a thread link and no reply text. Delivery depends on device registration, permissions and enabled channels. Ordinary BB alerts still follow your settings. Calls stay in BB and never dial a number.

Superpowers keeps one pending callback and up to three recent voicemail references per bot. Each expires after seven days. Cleanup runs when the plugin next checks the list or starts. Superpowers saves neither audio nor a copy of the text. Unpinning a bot or archiving the chat clears its callbacks. **Clear voicemail** keeps the original chat intact.

### Get a callback on the Lock Screen

1. **Already paired?** In the BB mobile app, open **Settings → This device → Notifications**. Under the server you use for this bot, enable **Push notifications** and allow the system prompt. Each server has a separate switch.
2. **Need the app?** Start on your computer in **Settings → Mobile**. Install the [BB mobile app](https://getbb.app/guides/work-from-anywhere), choose **Add mobile device** and scan the code in the app. Then enable notifications as above. A browser tab alone cannot register for BB mobile push.
3. On iPhone, open **Settings → Notifications**, select the BB app, and enable **Allow Notifications** and **Lock Screen**. Check [Focus and delivery settings](https://support.apple.com/guide/iphone/change-notification-settings-iph7c3d96bab/ios) if notifications arrive late.
4. In BB, open **Settings → Plugins → Superpowers → Bots → Bot callbacks** or expand **Phone alerts** in the bot’s call sheet. Check that this server lists an iOS registration. If the channel is off, enable **Mobile notifications** in BB’s **Push notifications** settings.
5. To test, lock your phone and select **Test alert → Send to all devices** from the computer. The test contains no chat content. BB broadcasts it to every enabled channel. A mobile acceptance means that the push service accepted at least one mobile delivery. Only the receiving device can confirm the banner appeared.
6. For your next callback, check **Also notify my devices** before choosing **Call me when done**. A tap on the notification opens BB. Read or play the notes from the bot’s phone button.

Superpowers shows counts per platform. The BB app handles registration. You never need to copy a token. Calls and voicemail continue to work if mobile push is unavailable.

### Give a pinned chat a job

<img src="../screenshots/assistant.png" width="290" alt="Bot rules on a phone, showing the focused setup button, four roles and the editable purpose.">

1. In **Rules**, start with Bot, Project lead, Researcher or Reviewer. Edit the purpose in your own words. Changing roles keeps custom text. **Use template** restores the selected role’s example.
2. Turn on **Use bot rules**. For a new profile, **Use focused setup** also selects Focus mode, Visual replies and on-demand access to this chat’s latest saved recap. You can adjust every choice before saving.
3. In **Briefing**, write a short standing brief or preview a saved BB Recap. Copy only the parts you want in every session. Link up to four other chats. The list uses BB’s current status to show which ones need you.
4. In **Apps**, set a preference for each connection you care about. **Prefer**, **Ask first** and **Avoid** guide the bot. BB and the provider enforce access. A configured server may still need sign-in. An entry in BB Gateway can be on or off for this chat.
5. Return to **Rules** to preview the instructions and their size. **Reset** affects the open tab. **Save** applies changes when BB next starts the provider session. It leaves any current run alone.

Rules can ask the bot to check thread ownership before duplicating work, reuse checkouts, preview disk cleanup and give a short handoff with evidence. No cleanup runs automatically. Rules belong to that exact BB chat. A provider handoff can retain the visual shortcut while the new thread starts with its own rules off. Child chats and forks never inherit them.

### Memory and schedules

**Memory → Check BB Memory** asks the server to filter the shared memory index. BB Memory returns full records to the server. The view shows up to 12 summaries written from this chat and labels each as global or shared with the project. These are not private bot notes. Nothing is added to the brief.

Open **Schedules** to check BB Automations for up to 24 agent schedules targeting this chat. Both views are read-only. If a companion is unavailable, check **Sidebar setup** for the plugin’s status.

### Short answers and visual evidence

**Focus mode** adapts the MIT-licensed *I Have ADHD* skill. It leads with the outcome, groups instructions into short steps and ends with one next action when needed. Ask for a full explanation or normal mode at any time. You don’t need to install a second skill.

**Visual replies** asks for an inline card when a comparison, decision or screenshot is easier to understand visually. [Set up Generative UI](#visual-shortcuts) to render cards in chat. Bot settings only show the companion’s status. For searchable lists and supported server views, Superpowers can also render [interactive MCP results](mcp-apps.md) on its own.

With **Use bot rules** and **Visual replies** enabled, a pinned bot can ask for missing preferences in a native **Task preferences** form. Choose one option per question and select **Send answers**, or choose **Skip**. The form covers scope, priority, audience and format. It expires after ten minutes and cannot grant permission to take an action. It needs a provider that can use BB tools.

<a id="what-enters-the-assistants-context"></a>

### What enters the bot’s context

The standing brief is limited to 700 characters and goes into each enabled session. Leave secrets out of it. With chat checks enabled, the bot can request current status and short saved summaries of the chats you selected via `superpowers_thread_brief`. Each summary is limited to 700 characters, marked as reference material and may be stale. No transcript is copied. If BB Recap is unavailable, the bot can still check status. Linking chats can make their summaries visible to the selected provider.

App discovery runs when you open Apps or save a new preference. The bot receives saved connection names, their sources and your preferences. The plugin does not import credentials or change provider configuration.

### Find BB threads

In a pinned bot’s **Rules**, enable **Check related BB chats**. Choose a scope under **Find BB threads** and save. Try “Find the checkout threads and suggest a one-line purpose for each. Flag any waiting for me.”

- **Linked chats only** keeps the directory off. Use **Briefing** to link up to four specific chats.
- **This project** lets the bot search active chat titles and IDs in its project.
- **All projects** extends that search to visible, active chats across BB projects. Use it only if the bot’s provider may see those titles.

On the next provider session, the two broader choices offer `superpowers_find_threads`. Each page returns up to ten titles, IDs, project IDs, child indicators and statuses. This tool cannot fetch transcripts, change purposes or send messages. It does not expand the saved recaps in **Briefing**. These settings govern the Superpowers tools. BB’s other tools and the provider keep their own permissions.

### Bot email

Bot email is optional. The BB owner adds one key for the installation, then assigns a different address to each pinned bot. Email and signed webhook references are separate.

1. In AgentMail, make a [restricted API key](https://docs.agentmail.to/permissions) with `inbox_read` and `message_read`. Add `inbox_create` only if you want BB to create addresses. No send permission is needed.
2. Open **Settings → Plugins → Superpowers → Bots → AgentMail API key**. Enter the key in BB’s secret field and save. Keep it out of messages, briefs and rules.
3. On a top-level chat choose **Pin as bot**. In **Bot settings → Rules**, enable **Use bot rules** and save. Reopen **Inbox → Bot email** over HTTPS or localhost.
4. Enter an existing primary address, or choose **Create a new address** and enter the name before `@agentmail.to`. Choose **Review** and check the address and bot before confirming. Creating an inbox uses your AgentMail account and may incur charges under your plan.
5. Choose **Check mail** for a preview. After BB next starts that bot’s provider session, you can also ask it to check its email. The tool returns up to five recent inbound previews from the latest 25 messages. Each includes the sender, subject, time and up to 180 characters of text. No attachment downloads or outgoing mail.

Email never wakes the bot. When you ask the bot to check, previews can enter its provider context and conversation. Treat incoming text as untrusted. Other bots, child chats, forks and provider handoffs do not inherit the connection.

**If creation was interrupted**, reopen **Bot email** and choose **Verify address**. This checks the original request without creating a second inbox. If verification fails, check the [AgentMail inbox list](https://docs.agentmail.to/inboxes) first. **Forget address** clears the pending link in BB only.

**To disconnect**, choose **Disconnect email**. Unpinning the bot, turning off its rules or archiving the chat also drops the connection. No mailbox or message is deleted in AgentMail. Clearing the plugin key stops access for every bot. To revoke the key itself, use AgentMail.

### Webhook inboxes

Use an inbox when another system can tell you about a new record. Ask your bot to review pending references when you want it to work. If you need a regular check at a particular hour, use a separate BB automation. Superpowers neither sets a schedule nor starts a turn on delivery.

1. Pin a top-level chat as a bot. Enable its rules and save. In a secure browser, select the bot’s avatar and choose **Inbox → Create webhook**. The URL and key belong to this exact BB thread. A provider handoff does not transfer them to a new thread.
2. Copy the URL and the signing key into your trusted sender. The key is available only until you leave the tab. If you lose it, **Rotate key** replaces both the key and URL and keeps the pending references. Store the key outside chats, screenshots and source control.
3. Send a test event. A badge shows the pending count. The event remains in **Inbox** until you clear it. **Clear inbox** dismisses all references you reviewed, leaving the original records alone. **Disconnect** removes the inbox and its pending references. Inbox controls take effect immediately.
4. When BB next starts this chat’s provider session, the bot gets a read-only tool named `superpowers_assistant_events`. Try “Check the inbox, look up each ticket in the connected support app and draft replies for review.” Reading events leaves them pending. Access to ticket details depends on your existing app permissions.

#### Sender contract

Use a sender that supports [Standard Webhooks v1](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md). It must be able to reach the copied BB address. Use HTTPS for remote delivery. A localhost address works only on the same machine. Superpowers does not open a tunnel, bypass sign-in at an upstream proxy or make a private server public.

Send a JSON POST of up to 2,048 bytes. Include only a lowercase dotted event type and a short record ID. Keep messages, customer data and secrets in the source application.

```json
{"type":"ticket.opened","reference":"CASE_476"}
```

Use two or three type segments, each starting with a letter and containing up to 24 lowercase letters, digits, hyphens or underscores. References are 1–64 ASCII letters, digits, underscores or hyphens, starting with a letter or digit. Common credential prefixes and BB thread IDs are rejected.

Use a stable `webhook-id` for retries and a current Unix timestamp in seconds for `webhook-timestamp`. The server accepts five minutes of clock skew. Set `webhook-signature` to `v1,` followed by the base64 HMAC-SHA256 signature of `id.timestamp.` followed by the original JSON bytes. Decode the base64 part of the signing key after removing the `whsec_` prefix.

| HTTP status | Sender action |
| --- | --- |
| 204 | Accepted, including duplicate IDs in the roughly ten-minute replay window. |
| 400 / 422 | Correct the content type, payload size or event fields. |
| 401 | Check the current URL, signing key, timestamp and bot eligibility. |
| 429 | Pause until the owner clears pending items or the replay window advances. Each inbox retains 25 references and up to 180 recent delivery IDs as hashes. |
| 503 | Check the BB host and private plugin storage before retrying. |

Only connect senders you trust. A signature authenticates the sender. A reference grants no permission to act. The UI requires BB owner access to inspect or manage the inbox. BB’s sign-in policy and administrators with local machine access remain part of that trust boundary.

## User servers

Open **Settings → Plugins → MCP connections → User servers**, or open **Superpowers → MCP connections** if your BB version uses a different layout. Pick a connected machine and filter by provider or search for a name. This view uses BB’s own import scanner. It requests user scope and displays names, provider, transport and import availability. It never starts a local command or copies provider credentials into BB.

BB manages imported HTTP connections. Local command servers remain in the provider that runs them. A configuration entry alone cannot establish that the current agent can use it. In **Bot settings → Apps**, use **BB**, **User** and **Project** to distinguish matching names. A preference changes guidance only.

## Chat tools

On a finished reply, **… → Draft interactive view** adds a request for a view of that specific answer. Sending is always up to you.

For an access review, the agent can show which roles were checked, whether the login screen loaded and who successfully signed in. If you need the launch link, ask to open the preview. For a saved email, the agent can show the wording already available in the chat and flag any missing text. These requests leave earlier messages and mailbox drafts unchanged.

In an existing chat, open **Chat tools → Tools**. On desktop, enable **Chat tools in desktop composer** under **This device** first. Select **Messages** for history search or **Panel tabs** to switch between tabs in this pane.

- Preview a workspace file or insert its reference, mention a chat or dictate text. Additions go to your draft. Review them before sending.
- Open **MCP connections** to inspect connection names and scopes or [work with the last result](mcp-apps.md). **Make a searchable list** works even when the provider returned ordinary text. It adds a request to the draft.
- Choose **Recent activity** to catch up or request an **Inline brief** to ask the agent a question.
- Choose **Tasks** for the [parent’s checklist and linked tickets](#parent-tasks).
- Choose **Chat context** to [review preferences, memory and token usage](#chat-context).
- Choose **Browser** to [check connections, watch a session or prepare a browser request](#choose-a-browser).

### Choose a browser

For example, put “Check the phone layout of my local test page” in the composer. Open **Chat tools → Tools → Browser**, choose the browser and select **Add to draft**. Superpowers checks that the target still matches and appends instructions. Check the complete draft before sending it. The normal BB machine and model pickers still control where your chat runs.

| Choice | When to use it | What must be available |
| --- | --- | --- |
| Headless browser | A trusted test on the chat machine with a fresh profile. | BB Browser Automation and a working local Chromium launch. BB disables the Chrome sandbox in this mode. Keep untrusted pages and personal sessions out. |
| BB Desktop | A new tab in a specific connected BB Desktop window. | BB Browser Automation and a connected instance. The tab can use that desktop profile’s cookies. |
| Browser Bridge | A particular connected browser profile, including on another machine. | Optional Desktop & Browser Agent, its Browser Bridge extension and the host connection. Keep its permission prompts enabled. One Bridge permission can cover the thread. |
| Ego | A workspace configured with the Ego browser skill. | The skill must be visible to the current provider. The agent still needs to check the installed runtime and its connection. |

**If a machine goes offline**, use **Refresh** and choose a different route explicitly. A server can run a trusted local test by itself. It won’t inherit the login state of a disconnected device. A page on `localhost` belongs to the browser’s machine. Respect workspace restrictions and existing handoffs. A browser request never authorizes native desktop control.

In a BB chat, `bb superpowers browser-status` returns route availability and counts without opening a page. A listed option means the integration is present. A launch, a particular website or a signed-in account can still be unavailable. The command omits tab names, addresses, profile selectors and host IDs. The draft includes the identifiers needed to target the chosen route.

### Review and watch browser actions

The draft asks the agent to propose each click or public text entry. BB displays the site, the control and any proposed text. Choose **Approve once** or **Decline**. The request expires after two minutes. A changed chat or turn invalidates the response. For example, an agent in an active turn can run `bb superpowers review-browser https://example.org type 'Search' 'Design systems'`.

This review depends on the agent following the request. It cannot intercept other tools or give the agent control by itself. Keep the browser’s native permissions on. Enter sensitive values yourself. Never put private data, passwords, codes or full links with query parameters into a review command. Leave uploads, keyboard actions, form submission, selections, dialogs and actions that change data to the person using the browser.

For this chat’s active BB Browser Automation sessions, choose **Watch** for a headless thumbnail or **Status** for a BB Desktop session. To control a desktop tab, choose **Take over** in BB Desktop. **Pause view** or **Pause updates** pauses the monitor while browser work continues.

Choose **Stop… → Stop session** to end that specific session. Escape cancels the confirmation. Press Escape again in the monitor to close it. Check BB if a stop is unconfirmed. For Browser Bridge use the extension’s pause control. For Ego use its own handoff.

### Learn a click sequence

In BB Desktop, open a trusted HTTPS page or local loopback test page in a chat’s Browser tab. Choose **Browser workflows → Learn clicks**. Interact with named buttons, links and tabs, then choose **Stop learning**. These are real clicks on the page. Use a test account where appropriate.

1. Review the steps. Learning stops after two minutes or 16 supported clicks. The recorder skips typing, forms, ambiguous controls and many sensitive actions. Page changes can end recording. Check the names for private information.
2. Choose **Review without saving** or name the workflow and choose **Save on device**. You can save up to eight per chat and site on this browser profile. Use the trash button and confirm to delete one.
3. Start from the same page and choose **Show target**. Verify the highlighted control before choosing **Click once**. A preview expires after 30 seconds. **Pause** clears the highlight. **Take over** returns control to you.

Each click requires a fresh confirmation and uses no model tokens. A matching button label cannot guarantee what an application will do. Check the actual page after each step, especially after a timeout. Superpowers never retries a click with an uncertain result.

## HTML reports

In Superpowers settings, choose **Setup → Make HTML preview the default**. You can also search for **HTML**. This changes the synced choices for `.html` and `.htm` across devices. Other extensions keep their current openers. File name rules take priority. To switch back, use **Settings → Files → File openers**.

Close any existing report tab and tap its link again. On desktop use the link’s **Open with → HTML preview** action for a single open. BB keeps its own controls for files up to 5 MiB. Larger reports stream from BB in a separate sandboxed frame. Use **Source** for BB’s file menu and code view, **Preview** to return to the page and the refresh icon to reload it. Above 32 MiB, tap **Load preview** first.

The frame uses BB’s authenticated file address so relative images can load alongside the report. Scripts can run in the sandbox and the page can request external resources. Open reports you trust. Superpowers creates no public link. Source-line links, historical Git files and files whose size or HTML response cannot be verified stay with BB.

## Media review

Open a local video or image from a chat. Choose **Annotate** in BB’s preview or in File Manager’s preview strip. If another viewer handles the file, choose **Media review** from BB’s file opener choices. For a settled chat message with BB-hosted images, choose **Annotate image** or **Annotate images** from the message menu.

1. Pause a video at the edit. Drag the timeline or use **Previous frame** and **Next frame**. With the timeline focused, press ← or → to move 0.1 seconds, or add Shift for one second. Type a time such as **1:12.450** in the elapsed time field and press Enter to jump. Escape cancels a typed jump. The first mark or comment keystroke fixes the time. **Use playhead** moves the pending comment to another time.
2. Choose **Mark** to tap a point or drag a box. Choose the red **Pen** to draw with a finger, stylus or mouse. A drawing can stand on its own. Undo a stroke with **Ctrl/⌘ + Z** and redo with **Ctrl/⌘ + Shift + Z** when focus is outside a text field.
3. Use **Expand media** for more room. Pinch with two fingers or select **Zoom in**. Use the hand to pan, then select the pen to draw. **Fit media** restores the whole frame. The marks stay aligned as you zoom and rotate.
4. Choose **Add comment** or press **Ctrl/⌘ + Enter**. Pick a diamond on the timeline or a comment in **Notes** to jump to its frame. **Loop** replays up to 1.5 seconds on each side of the selected comment, or the playhead if none is selected. Select another comment to move the loop. Seek outside the range or press **Stop looping** to leave it.
5. Mark an edit **Fixed** to keep it in the review and omit it from feedback. **Reopen** brings it back. If you scrub away from an unfinished drawing, **Return to drawing** takes you back.
6. Choose **Add to chat** to append the open comments and the last unsaved edit to your draft. The text includes a file reference or message and image number, timecodes and positions as percentages from the top left. For a drawing, the position describes the area it covers. Existing text and attachments stay in place. Review and send when ready.

**Attach drawing** is off by default. Select it before **Add to chat** to upload one JPEG of the full marked frames to BB’s draft attachments. Check the whole frame for private details, including areas outside the zoomed view. A comment can have up to 24 strokes. The JPEG supports up to six distinct pen-marked frames and 4 MiB. For longer reviews you can add the text alone or split the review. If capture fails, uncheck the option to keep your text.

**Copy notes** copies the edit list as text. If the source chat is unavailable, use **Copy review**. The original file stays unchanged and signed preview URLs stay out of the draft.

For a preview tied to a chat, the browser saves up to 40 comments per item, your unfinished note, drawings and Studio settings. They survive a reload on this device. Use **Compare → Clear review…** to remove that item's local notes, Studio settings and comparisons. If you see a storage warning, copy anything important before leaving. Unbound previews keep recent notes in memory only.

Playback depends on BB and your browser’s codec support. MP4, WebM, MOV, M4V, OGV, PNG, JPEG, WebP, GIF, AVIF and BMP files are eligible when BB supplies a compatible preview. The message action only uses images served by this BB instance. If BB cannot identify one matching preview, Superpowers leaves the original viewer alone.

### Media Studio

Choose **Annotate → Studio** on a video or image. **Comments** brings the editor back with your unfinished note intact. Escape also returns to comments.

You can switch between desktop and phone widths during a chat review. The same player, playhead, unfinished note and Studio controls stay open as BB changes the panel into a drawer. If the selected file, preview or draft changes, use **Copy review** to keep the feedback.

- **Caption** previews one title of up to 240 characters. Pick a local font, a palette or custom colour, and a backdrop. Choose one of nine anchors, drag on the preview or focus the frame and use the arrow keys. Shift moves farther. **Add as comment** records the text, centre, size, opacity and styling at the playhead. It takes a snapshot of the suggestion. You can keep experimenting without changing the note.
- **Motion** is available on video. Set a first keyframe, seek and move the title. After the first key, changes to position, size and opacity set or update a key at the playhead. Choose **Linear**, **Ease in & out** or **Hold** and press Play. The timeline switches to mint diamonds in Motion. Tap one to revisit a key or use the list to edit or remove it. A caption supports up to 64 keys.
- **Layers** shows and hides the caption, red pen, comment markers and a safe area inset 10% from each edge. Use **All markup** to check the underlying frame and restore your choices. Layer visibility affects the preview and marked PNG. The draft attachment option always uses the open pen drawings.
- **Export** saves the whole image or current video frame as a PNG. **Clean** uses only the source. **Marked** includes visible layers at that time, including the safe area if enabled. Check the whole frame for private details before sharing. Choose a long edge of 720, 1280 or 1920 pixels, or original size up to 4096 pixels. Smaller sources keep their dimensions. The browser creates the file locally. The video and original file stay unchanged.

**Frame rate** starts at 30 fps until playback provides an estimate. Select a known rate in **Motion** for more precise steps. Variable-rate footage and browser seeking can affect which frame appears.

In **Export → My presets**, save up to eight named looks on this device. Each stores styling, size, opacity, layer switches and PNG options. Applying a preset keeps the current caption text, position and keyframes. Animated size and opacity keep their keyed values. Delete presets individually in **My presets**. They are shared across reviews on the same BB site and browser profile.

### Ask an agent to make the edit

Send the review with the source and the outcome you want. For example, “Keep the opening reaction. Bring in the chapter label after the speaker pauses, then export a new MP4 and check the marked frames.” The [Media Studio skill](../skills/media-studio/SKILL.md) gives the agent a workflow for reading sent notes, preserving the original and checking the new cut. The agent cannot read unsent notes or drawings on your device.

**Settings → Plugins → Superpowers → Agents → Media Studio skill** is on by default. Superpowers offers one skill description to eligible top-level chats and bots, including untitled chats. A clear media title such as “Video editing” also gets a short reminder. The agent decides when to read the skill. You can request it by name. Child chats and forks do not inherit it from Superpowers. An existing provider session may need to start again to pick up a change.

The skill points to [shot and motion direction](../skills/media-studio/references/direction.md) and [rendering and cleanup](../skills/media-studio/references/production.md) as needed. It adds no renderer, downloads no tools and starts no workers. Movie exports use the tools available in your environment. Temporary workers require authorization and verified cleanup. The viewer's own **Export** still saves PNG frames.

### Compare revisions

1. Add comments to the original and keep each version under a different filename or in a different message. A path points to the current file. Overwriting it does not save an earlier copy.
2. Open the new version in the same chat and checkout. Choose **Annotate → Compare**. Select a reviewed original of the same media type. If the original is missing after a reload, open it in BB again. You can also choose a matching local file for this comparison. The browser does not upload it.
3. Drag the divider or focus it and use the arrow keys. **Original**, **Wipe** and **Revision** switch between views. Toggle **Marks** to check the artwork without the original red pen or box.
4. For video, choose a comment and move the revision playhead or enter an exact time. On a phone, open **Adjust timing** first. **Align all** applies that time shift to every comment and replaces individual adjustments. **Just this note** changes one. **Reset timing** restores the original times.
5. Use **Mark fixed** or **Reopen** for each comment. A comment outside a shorter cut needs a new time or a fix before you can add the list. **Add open to chat** appends just the outstanding edits as text, with positions and revised times. Check the draft before sending. **Copy open** also works without a composer.

Each revision keeps decisions for its 12 most recent comparisons. Changing saved comments on the original starts a fresh comparison. Edits in one revision leave the original comments intact.

## Pinned outputs

Choose **Pin output** from a finished message’s menu. For a file, open **Chat tools → Tools → Files** and select the pin beside its name. In a review, **Compare → Pin file** also works when BB identifies a specific workspace or chat file.

Open **Thread context → Pinned outputs** for the three newest pins and **Show more** for the rest. The section appears after the first pin. On a phone, use **Chat tools → Tools → Pinned outputs**. Choose a pin to open the file or go to the message. Hover or focus a desktop row to rename or unpin it. On touchscreens those actions stay visible.

A chat can have 32 pins. Renaming a pin changes only its label. Pins point to messages and files in BB, so a moved or deleted file may become unavailable. Workspace pins require the same checkout. Pin the message containing a release link to keep the link with its context.

## Inline briefs

Open a chat and choose **+ → Inline brief** or search for **Inline brief** in BB’s command palette. Pick a request with a tap or use the arrow keys and Enter. It lands at the end of the current draft. Edit it, add context or attach evidence, then send when you’re ready.

| Pick | What it asks the agent to return |
| --- | --- |
| Catch me up | What needs your attention, progress, blockers and next steps |
| Help me decide | The main open decision, trade-offs and a recommended choice you can answer in chat |
| Review the work | What passed, failed or remains untested, with comparisons when real images exist |
| Refresh the brief | A new snapshot showing what changed and what still needs you |
| Compare screenshots | Labelled before and after images with a wipe control, or the missing shot if the pair is incomplete |
| Make a cut list | A timeline of the video notes shared with the agent, including timestamps and marked positions |
| Review email | The subject, request and status, with **Copy reply** for a suggestion or **Open in Slashy** and **Copy draft** when the saved result provides a verified link and text |
| Explore results | A priority list, comparison or chart drawn from the results already in this chat |
| Check a release | A trace from commit to deployment with mismatches and gaps in the available evidence |

The picker uses your current composer and provider. It adds no automatic prompt to other chats. There is no background summarizer, generated web page or second agent. Sending uses a regular turn. Replies depend on the provider and the available context. With [Generative UI](https://github.com/ComicBit/bb-plugin-genui) active, the request asks for an inline card. Otherwise it asks for concise text. Each reply stays in the history. Refresh asks for a new answer and leaves earlier ones intact.

If you also use Thread Pages, it controls its own page creation. Turn off **Agent instructions** in that plugin if you prefer manual pages only. Superpowers never changes that setting.

### CLI Manager

An app’s MCP server can add hundreds of tool descriptions to every chat. [CLI Manager](https://github.com/itsjustanks/bb-plugin-cli-manager) gives agents one command instead, so they look a tool up only when they need it. Reviewed lookups run at once. Anything that may cost money, contact people or change something shows you a card first.

Open **Settings → Plugins → Superpowers → Setup → Sidebar setup** and select **Review CLI Manager install**. The latest release comes from the repository above and runs with full trust on your BB server. Choose **Install CLI Manager** only if you trust the source. If you lose the connection, refresh the status or inspect **Plugins** before retrying. Superpowers never installs it on its own, and it leaves an existing copy and its settings alone.

### Visual shortcuts

**Set up cards.** Open **Settings → Plugins → Superpowers → Setup → Sidebar setup**. If GenUI is absent, select **Review GenUI install**. Check the author, version and commit against [ComicBit’s repository](https://github.com/ComicBit/bb-plugin-genui). Community plugins run with full trust on your BB server. Choose **Install Generative UI** only if you trust the source. BB checks the source again before installing it. If you lose the connection, refresh the status or inspect **Plugins** before retrying.

If GenUI is present, use **Manage Generative UI** to check or enable it. Superpowers leaves that copy and its settings alone. Start a new provider session for GenUI’s instructions to take effect. Plain-text briefs work without it.

**Prefer an answer here.** Turn on **Suggest interactive MCP results** in Superpowers settings. For a bot with its own rules use **Visual replies**. In new top-level provider sessions the agent gets a short hint and access to the [Inline results skill](../skills/inline-results/SKILL.md). It can load seven layouts on demand, including access reviews. Child chats and forks skip this setup. The switch starts off and grants no connector access.

**Try a shortcut.** Search for **GenUI** in the command palette and choose one of the five visual requests. You can assign keys in BB’s keyboard settings. For a cut list, first use **Add to chat** in Media Studio so the draft contains your timecoded notes. For a comparison, attach both images and identify the original. The release check uses the evidence in the chat and asks the agent to flag anything it cannot verify.

**Save your own.** Expand **Visual shortcuts** in Sidebar setup and choose **Add shortcut**. Give it a name and a request, such as “Group the tasks in this chat by progress on a board.” Superpowers adds the card format and a plain-text fallback for you. Reopen **+ → Inline brief**, **Chat tools → Inline brief** or a pinned bot’s **Brief** button to use it. Select its name in settings to edit or remove it.

## Thread mentions

Type `@` and a few letters in BB’s stock composer. When several threads match, use the provider and pin badges to tell them apart. **Open** means unarchived. A thread can be open and idle, running or waiting for input.

BB searches active chats. Selected mentions and message links keep their badges. If you archive a referenced chat, an existing link can show **Archived** or **Archived, pinned**. Badges stay out of the draft, clipboard and outgoing message.

BB 0.52 has no plugin slot for picker badges. Superpowers checks the stock picker’s React key and uses BB’s structured reference for selected mentions. An unknown key, unavailable thread or unsupported composer leaves the name plain. It never guesses by title. To turn badges off, use **This device → Thread mention badges**.

## Provider switches

Changing models under one provider keeps the chat. Changing providers starts a new BB thread when you send. With **Keep provider switches together** and **Fold sub-agents into their parent chat** on, the latest session takes the shared sidebar row. Turn on **Expandable sub-agents** to see earlier sessions and their children beneath it.

![Provider sessions with the latest Codex chat, the earlier pinned Claude Code chat and the Replace action](../screenshots/sessions.png)

In this example, *Checkout review* is pinned in Claude Code. The new Codex thread is called *Checkout review · final pass*.

1. **Group only** keeps both names. Open **Sessions** to visit either history. The shared row reflects the group’s pin. Both underlying BB chats keep their names and pins.
2. **Sessions → Replace** previews the changes. If you confirm, the Codex thread becomes *Checkout review* at the original pin position. The earlier thread becomes *Checkout review · Claude Code* and loses its pin. If the earlier thread was unpinned, the new one will also be unpinned. Alphabetical pins still follow title order.
3. **Show separately** splits the row again. You can regroup it later. To reverse a previous rename or pin change, edit the affected chat in BB.

### Choose the default

Superpowers now defaults to **Replace**. To keep both titles, turn off **Settings → Plugins → Superpowers → Chats → Replace on provider switch**. An explicitly saved preference still wins. Clear the checkbox above the composer to group just the next switch without moving pins or changing names. BB may generate a title during handoff. Replace can still give the new thread the earlier title. If the names or pins change while you review, reopen **Sessions** for an updated preview.

### Why two sessions might stay separate

Superpowers checks the first request of a new, user-started chat for BB’s structured continuation reference. Both chats must be visible and share their project, environment and parent. Forks and ambiguous branches stay separate. A matching reference can group chats. Automatic replacement also requires the provider picker action, submission and linked destination in the same window. Reloading clears a pending choice.

Each provider retains a separate transcript. BB keeps the original parent links and running jobs. Superpowers stores up to 400 pairs of IDs with their grouping and replacement choices. It does not import old message histories on startup. A linked session stays protected from the plugin’s archive action until you separate it or BB confirms that all its linked peers are archived.

## Screen layouts

Choose **Adaptive**, **Comfortable** or **Compact** in **This device**. Changes stay in that browser. You can reset the layout without changing your folders, bot rules or BB’s UI Scale. **Sidebar setup** also checks for optional companion plugins.

Use **Comfortable** to separate titles from project and status details on a second line. The type size stays consistent when the sidebar narrows or the focus tabs change. **Compact** fits more chats by putting details beside the title.

Adjust BB’s **UI Scale** on each device. Text in the sidebar, preview, task list and tools follows the same scale as the rest of BB. The old **Larger chat text** preference is ignored. Touch controls keep a minimum hit area, and the native composer keeps its own typography.

### Desktop

Double-click a chat or child title in the sidebar to rename it. Enter saves and Escape cancels. BB handles the title above the conversation. Superpowers leaves your choice of header title provider alone.

The following two desktop options under **This device** start off.

- **Compact desktop navigation** puts New and the first three visible destinations on one line. Open **…** to search all destinations. Hold Command or Control when opening one to request a split. This requires Superpowers as your navigation provider. Turn it off to restore BB’s Top list.
- **Chat tools in desktop composer** adds the **Chat tools** shortcut beside the model controls in a wide main composer. It opens **Messages** with the search field focused. Enter jumps to a match. Narrow split panes hide the shortcut until it fits again.

### Phones and folding screens

Choose Superpowers for **Navigation** to use one row of shortcuts in BB’s drawer. Tap **…** to reach all destinations, including hidden ones. **Customize** uses BB’s saved order. On a short landscape screen the shortcuts remain available beside the conversation.

- Swipe the folders sideways or use Tab to reveal each folder. The labels keep 44-pixel touch targets. Small touch windows use smaller chat and bot avatars.
- Tap the count next to the title for related threads. A blue ring marks work in progress and stays still under reduced motion. An amber dot flags attention. If the header has too little room, look for the row below the title.
- Tap a collapsed draft to reveal plugin actions. Open **Chat tools** beside the composer controls. Choose **Tools**, **Messages** or **Panel tabs**.
- **Panel tabs** opens an existing tab in the current pane. Use BB’s **Reply in side chat** to start a new side chat. **Hide right panel** leaves tabs open. The rightmost header button opens the native panel. A wide split also has controls in the panel header.

**Phone composer spacing** is available under **This device** and in the **…** menu. The draft starts at one line and grows as you type. On resize, the focused editor scrolls to keep the insertion point visible. BB handles the keyboard, selection, recording, provider settings and sending. Other composers, secondary panes and recording mode may keep their own controls.

Superpowers uses the primary pointer and available window size. Touch layouts apply up to 767 CSS pixels wide and in short landscape windows up to 1024 × 700. A mouse in a narrow desktop window keeps the desktop header.

The compact drawer remembers its scroll position for up to twelve folders in the current window. Returning from search restores the previous folder offset. Back to top sits beside the folder controls. A full reload clears the saved positions.

### Browser width

**Open Browser full width** is on by default in **This device**. In the BB desktop app, opening a single Browser tab expands it over the chat using BB’s own Full Screen control. Browser history and zoom stay in that same tab. **Back to chat** hides the panel and keeps the tab. On New thread and plugin pages the same button reads **Return**. **Close browser tab** closes only the selected tab.

Use BB’s restore control to work side by side for this visit. Switch off **Open Browser full width** to keep BB’s normal panel size on this device. Other panel tabs retain the earlier width when you leave a Browser view that Superpowers expanded. Existing splits and mobile drawers keep BB’s layout. If BB’s toolbar or full-width control is unavailable, you can still use BB’s usual panel controls.

## Message history

**This device → Load older messages on scroll** is on by default. Follow a live reply without repeatedly loading the same older messages. Scroll up, swipe down inside the conversation or use Page Up to bring in history. If only a short turn fits, it sits near the composer with room to scroll above it. BB still shows a loading message for slow requests and a retry button after a failure.

BB 0.52.0 can preload a page up to three screens away, then drop it while following the latest reply. A long turn with many folded steps can trigger that cycle repeatedly. Superpowers adjusts the position BB measures for its automatic loading marker while the chat follows the latest reply. The visible label stays in place. The adjustment applies to the recognized stock layout and ends when you scroll away. To restore BB’s standard preloading, turn the switch off.

**Messages** is a separate shortcut in Chat tools. It searches the previews of prompts and replies in the current chat. It shows the newest 30 matches first. Choose **Show older messages** for another page. Superpowers reads these previews only while the picker is open.

## Archive review

Open **Thread context → Child threads** and hover over a row or use Tab. The archive button replaces the time. On a phone, open the child count in the header and tap the archive icon beside a chat. Both open a review for just that child. To keep the stock list, switch off **Child thread bar** in Superpowers settings.

**Shared** means the child uses the parent’s checkout. For separate branches, **Merged** means BB Git found the tip or equivalent changes in the comparison branch. **Unmerged** means there are commits ahead. **Edits** flags uncommitted or untracked files. **Base** means the checkout is already on the comparison branch. If BB lacks evidence, the row says **Unknown**. Hover over the status for the comparison target. BB uses local Git references, which may lag a remote. A badge does not verify a GitHub PR or a deployment.

For a separate checkout with a verified branch, expand the change count or PR number. Local file totals appear with line counts when complete. A matching BB GitHub PR Status result adds the PR link, target, checks, review and merge status. These describe the remote branch and can differ from unpushed work. **No pull request** means BB reported none. **PR status unavailable** means the result was missing or could not be matched. This feed does not verify deployments. Only the existing local archive checks determine eligibility.

![The archive checklist leaves a running payment test and a queued email task open while receipt copy is eligible for review](../screenshots/archive.png)

Open **Archive child threads** beneath a parent title or in its sidebar menu. On a phone, tap the count and choose **Review for archive**. For one eligible leaf, select its archive icon in the expanded sidebar.

1. Read the outcome and save any files or results you need. Merge any code you want to keep.
2. Select the finished children. The checklist starts empty and explains disabled rows.
3. Confirm that you saved the results and integrated the changes. Choose **Archive selected**. The parent stays open.

**BB retention applies.** Your policy may delete stored thread files on archive and conversation history later. After the last open chat leaves an unheld BB-managed worktree, BB can retire its files and branch. Shared and manually attached checkouts remain. An archive alone does not guarantee freed disk space.

Separate worktrees require individual review. Superpowers checks the managed checkout, the local merge target against the parent branch, uncommitted files and other chats or holds keeping the checkout alive. It repeats the check at confirmation and keeps the chat open if the evidence changes. Save ignored files and unsaved editor changes yourself. Git cannot reliably see them.

The desktop enhancement uses BB’s own row and list components inside the expanded **Child threads** section. BB 0.52 offers no per-child action slot. If the native layout changes or the section cannot be located unambiguously, the original list stays available. Use the header count for the same review.

Superpowers checks each selected thread again before asking BB to archive it. Main chats, protected workspace chats, pins, live work, pending input, unsent drafts, scheduled work, separate checkouts, linked work and threads with dependents stay out of bulk archive. Review separate worktrees individually. BB’s final check and archive are separate operations.

**Can’t check Automations** means Superpowers could not read BB’s schedule list. Enable BB’s **Automations** plugin for this check. If the schedule, background work or archive scope cannot be checked, the affected row stays disabled. If BB returns an ambiguous result, Superpowers stops processing the selection. Check the archive before trying again.

## Data and switching back

| Data | Where it lives |
| --- | --- |
| Messages, native pins, titles, parent links and archives | BB. Changes here appear in every thread list. |
| Project context and knowledge | Project labels, notes, working agreements and uploaded text live in plugin storage. Sharing agreements is optional. Root guides and edited skill files are workspace files. |
| Project work | Task launch records prevent duplicate requests. Existing boards and task bindings live in BB Tasks. Opening Work so far reads recent results on demand. |
| Folder briefs | Owner-only notes and approved membership IDs in plugin storage, kept separate from layout history. Only enabled guidance is supplied to the relevant providers. |
| Folders, folder history, row preferences, main-chat choices and provider links | Superpowers’ plugin storage and metadata in BB. |
| Bot profiles, role settings, selected thread IDs, standing briefs and app preferences | Superpowers’ plugin storage in BB. Enabled instructions are shared with that chat’s provider. |
| Bot email | BB’s plugin secret store holds the AgentMail key. Plugin storage holds the address and identifiers for the assignment and its verification. AgentMail keeps the mail. Previews requested by a bot can enter its chat. |
| Thread suggestions | A local, temporary check of the current draft and loaded preview text. A send action starts a separate BB conversation. |
| Chat preferences | The current pair and four previous versions live in BB’s Superpowers storage, with optional source message numbers. Deleting a chat removes its notes. The owner-only panel reads BB Memory summaries and usage on demand. Superpowers keeps neither the shared memory list nor usage snapshots in storage. |
| Optional webhook inboxes | BB’s plugin storage holds endpoint IDs, pending references, receipt hashes and times. A separate private file holds installation key material. Requested references can enter the bot’s provider context. |
| Voice calls | BB’s configured transcription service receives each finished clip, even if you later discard the text. Superpowers saves no recordings. Sent text enters the selected chat. Readback uses a browser voice marked as local. |
| Browser requests | The owner’s picker shows connection metadata. Chosen identifiers enter the draft. Review proposals can appear in BB history. Headless previews may contain page content. Superpowers displays them in memory while watching. |
| Browser workflows | This device stores the thread ID, site origin, workflow name, control types, labels and matching fingerprints. Anyone using this browser profile can see them. Raw page addresses beyond the origin, typed values and screenshots stay out of saved steps. |
| Device switches and recent visits | Local browser storage. **Since your last visit** remembers up to 100 chat IDs and visit times. It stores no message bodies. |
| Visual shortcuts | Up to three names and prompts in this browser profile. Other people using the same profile can see them. Keep secrets out. A chosen prompt enters the BB draft and reaches the agent when you send it. |
| Media reviews | This device’s browser stores the chat and item identifiers, filenames, comments, markings, timing, fix decisions, captions, keyframes and styling. Named presets live separately. Preview links and media bytes stay out of those records. Clearing site data removes reviews and presets. Downloaded PNGs stay on your device. |
| Pinned outputs | BB thread metadata stores the message number and role or file address, pin time and optional label. Opening the list can read BB’s message previews. Unpinning leaves the original intact. |
| [MCP apps](mcp-apps.md) | Temporary sessions on the BB server. Requests run after review. An agent-written result remains in the reply like other conversation text. |

The plugin uses BB’s own thread and provider metadata. Badges need no transcript. Handoff detection checks the first request as described above. The sidebar works without an extra account or API key. Connecting bot email requires an AgentMail account. Optional integrations use their own services and permissions.

Choose your previous thread list and navigation in **Settings → Appearance**. Chat Sidebar and Superpowers can coexist and have separate folders and settings. If you also want to remove badges and composer changes, disable Superpowers under **Settings → Plugins**. Changes already made to BB titles, pins or archives remain in BB.

## Contributing

Keep the lockfile. Run the [development checks](../README.md#development) with the installed BB CLI. For an editable local installation, run `bb plugin install .` in a checkout you intend to keep.

Use fictional data for screenshots and archive tests. Verify desktop rename, a narrow touch drawer and a wide split before changing a BB integration. When reporting a layout issue, include the BB and plugin versions, viewport size, pointer type and relevant device switches. Remove project names, account details and conversation text from evidence.

For history changes, test a long turn whose folded content fits on screen and one that scrolls. Confirm that following the latest reply stays quiet, scrolling up retains the older page, and returning to the bottom stays quiet again. Exercise a slow request, a failed request and keyboard retry. DOM tests cover selector scope and cleanup. Test the actual scroll behavior in a browser.
