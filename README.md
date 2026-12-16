# Superpowers for BB

Find the active conversation when several agents share a project. Expand child threads in place, keep a favourite chat above your folders, and move between provider sessions without losing your spot in the list.

![Superpowers showing one assistant and three children under Checkout review](screenshots/threads.png)

The screenshots use fictional chats in a test window with BB styles. This example has compact desktop navigation and Chat tools turned on under **This device**.

## Get started

Use BB 0.52.0 or later and a recent Node.js installation. The source build was checked with Node 24 and the locked BB plugin SDK. You do not need a separate account or an API key. Keep BB’s Automations plugin enabled if you want to review children for archive.

1. Extract the source in a folder you plan to keep. In that folder, run `npm ci`, then `bb plugin build` and `bb plugin install .`.
2. Open **Settings → Plugins → Superpowers → Sidebar setup**. Choose **Open Appearance** and set **Sidebar thread list** to **Superpowers**. For one-line shortcuts, choose **Superpowers** under **Navigation** too. Return to setup and select **Refresh** to check both choices.
3. In Superpowers settings, enable **Expandable sub-agents** and leave **Fold sub-agents into their parent chat** on. You can now expand a branch by its count. If you prefer a flat list, turn folding off.
4. To match the example, turn on **Main chats**, **Child chat providers** and **Search button**. Choose **Alphabetical pins** if you prefer title order. You can change these choices independently.

The plugin leaves your provider accounts, model choices, permission settings and existing chats in BB.

## Open a conversation

Select the number beside a parent to expand it. The main chat appears first, followed by related work. Clicking the parent still opens the parent. Use its context menu to open, choose or clear a main chat.

- **Search button** sits beside the folder tabs. Each matching child opens directly, with its parent shown underneath. Escape clears the search and returns focus to the button.
- **Alphabetical pins** sorts the visible pins by title. Switch it off to use BB’s saved drag order.
- **Main chats** reads the choice saved in the parent’s plugin metadata. Only a visible, unarchived direct child of the same project can be shown as main.
- **Child chat providers** identifies each child’s provider. It does not change model selection.
- **Child threads** opens from the child count in a parent’s header. Pick any child, or use the parent link in a child to go back. A leaf with siblings also has a thread switcher. Opening this list uses sidebar data and the main-chat choice. It does not fetch transcripts or initiate archive checks.
- Expand or collapse each branch independently. Use Right to expand or enter a branch, and Left to collapse it or go back up. The child picker in the header adds a search field at six children. Search by name, provider or status and use Enter to open a match.

## Give the assistant its own shortcut

Choose **Show as assistant** in the menu of one top-level chat. Use the gear beside it to set a sidebar name, icon, colour and second line. **Automatic** follows the existing chat colour. Search finds the shortcut by both its nickname and its current BB title.

The shortcut scrolls with the list. Show it above every folder or only above All. On desktop it can open in a split. Small screens open the current pane. **Remove assistant shortcut** restores the normal list position. Each chosen thread keeps its own saved appearance. Reset and Save to restore the defaults. These options leave the agent’s title, instructions, model, permissions and schedules alone.

## Pick the right @mention

Type `@` and part of a thread name. In BB’s stock composer, the badge beside each thread shows its provider and whether the chat is open or pinned. Selected mentions and message links keep their badges in the conversation. If the thread is archived later, the badge changes to **Archived**. An archived thread can also retain its pin. **Open** describes the archive state, regardless of whether the agent is working.

BB searches active threads. The picker in BB 0.52 has no badge slot, so Superpowers reads the stock row’s React key to identify the thread. If that key changes format, the row stays plain. Selected mentions use BB’s structured reference. Superpowers never matches by title, reads a transcript for a badge or adds badge text to the prompt. Turn off **Thread mention badges** in **Settings → Plugins → Superpowers → This device** to hide them.

## Switch providers without losing your place

Choosing another model from the same provider keeps the current thread. Moving to another provider starts a new BB thread when you send. With **Keep provider switches together** and **Fold sub-agents into their parent chat**, the newest session takes the sidebar row. Turn on **Expandable sub-agents** to see **Earlier** sessions and their children under that row.

- **Group only** is the default. The sidebar uses the group's pin while keeping the original BB names and pins. Open **Sessions** in the chat header to visit either history, show them separately or regroup them.
- **Sessions → Replace** previews how the names and pins will change in BB. The newest chat inherits the earlier title and its pinned position, or stays unpinned if the earlier chat was unpinned. The earlier chat gets a provider label such as `Checkout · Claude Code` and becomes unpinned. Alphabetical pins still follow the title.
- **Settings → Plugins → Superpowers → Replace on provider switch** makes Replace the default for future switches. Clear the checkbox above the composer to group just that switch without renaming or moving pins. If BB generates a title as the new chat opens, the earlier name can still take its place. If a name or pin changes during review, open **Sessions** to check the latest details.

Superpowers recognizes new user-started cross-provider handoffs while loaded. It checks the first request for BB’s structured continuation reference and requires the same visible project, environment and parent. A matching reference can group sessions. Automatic replacement additionally requires the provider picker, submission and linked destination in the same window. BB gives each provider its own thread ID and history. Replace keeps both histories intact and changes only the titles, pins and sidebar grouping. A reload drops pending choices. Forks and ambiguous branches remain separate.

BB keeps both transcripts, parent links and running jobs. **Show separately** changes grouping only. Names and pins changed by Replace stay changed across BB. The plugin keeps up to 400 pairs of IDs with grouping and replacement choices, without storing messages or importing past histories on startup. Each session stays protected from this plugin’s archive action until you separate it or BB confirms that all linked peers are archived.

## Make room for more chats on desktop

Double-click a chat or child title to rename it in place. Enter saves and Escape cancels. BB still handles the title above the conversation.

In **Settings → Plugins → Superpowers → This device**, desktop users have two independent options. Both start off.

- **Compact desktop navigation** puts New and your first three visible destinations on one line. Choose **…** to search every destination. Hold Command or Control when opening one to request a split. This option needs **Superpowers** selected for **Navigation** in Appearance. Turn it off to restore BB’s Top list.
- **Chat tools in desktop composer** adds a chat search icon beside the model controls in a wide main composer. It opens **Messages** with the search field focused. Type to filter the previews and press Enter to jump, or choose **Panel tabs** to switch panels. A narrow split hides the shortcut until there is room again.

## Fold, unfold or work side by side

![The related thread picker on a wide touch screen](screenshots/thread-picker.png)

Choose **Superpowers** under **Settings → Appearance → Navigation** as well as the thread list. On phones, the standard BB sidebar opens with a single row of shortcuts. Tap **…** for all destinations, including hidden ones. **Customize** uses BB’s own ordering. On a short landscape touch screen, you keep those shortcuts even when BB shows the sidebar beside the conversation.

Folder labels fit inside 44-pixel touch targets. Small touch windows use smaller chat and assistant avatars. Swipe the folders sideways when there are more, or use Tab to reveal each folder without moving the conversation list.

On a touch screen, tap the branch count next to the title to see related threads. A blue ring means work is underway. It stays still with reduced motion. An amber dot means a thread needs attention. The picker also offers parent navigation and provider history when available. **Review for archive** opens the normal checklist. If the pane is too narrow or BB changes its header, look for the original row below the title.

Superpowers uses the primary pointer and available window size. The touch layout applies up to 767 CSS pixels wide and to landscape windows up to 1024 wide by 700 high. A mouse in a narrow desktop window retains BB’s desktop header. Superpowers never registers a replacement title or changes your synced choice.

The desktop and phone lists use BB’s scroll area. The compact drawer remembers its position for up to twelve folders in the current window. Returning from a text search restores the previous folder offset. Back to top sits beside the folder buttons so it can’t cover the last chat. In the destinations drawer, search stays above the scroll area. These positions reset on a full reload.

**Phone composer spacing** applies to this device. Change it at the end of **…** or in **This device** in plugin settings. In the expanded composer, the draft starts at one line and grows with your text. When the window resizes, only the focused editor scrolls to keep the insertion point visible. BB still handles the keyboard, selection, composition, recording, model and sending.

Tap the collapsed draft to reveal plugin actions. On phones and short touch windows, use the split-panel icon in the main composer to open **Chat tools**. It sits beside the draft when the model controls need more room. In a wide chat a second icon opens **Messages** directly.

- **Panel tabs** reopens a tab in this pane, including an existing Side chat. Use BB’s **Reply in side chat** to start a new one. **Hide right panel** leaves tabs open.
- **Messages** jumps to your prompts and agent replies in the current chat. Search looks in BB’s message previews. Results start with the newest 30 matches. Open **Show older messages** for another page. The picker reads these previews only while Messages is open.
- The header’s rightmost button opens the native panel. In a wide split, use the controls in the panel header to hide it.

These controls use the BB 0.52 stock composer layout. An unsupported composer, recording, and secondary composers keep their own actions. Turning the device option off restores BB’s layout.

## Archive finished children

![Archive review keeps running and queued chats open](screenshots/archive.png)

Open **Archive child threads** under a parent title or in its sidebar menu. On touch screens, you can also tap the branch count and choose **Review for archive**. Select only the outcomes you have reviewed, keep the files you need in the parent, and confirm that you have integrated any changes. BB’s retention settings apply to archived files and history. The list starts with no selection. The **Child thread bar** setting hides the header shortcut without removing the sidebar menu.

For one child, expand the parent in the sidebar and use the archive icon beside an eligible leaf. Only that chat enters review. Main, protected and busy chats can still be opened. The parent checklist explains why individual chats stay open.

Superpowers rereads each selected child before asking BB to archive it. It leaves the parent, main chat, protected workspace conversations, pins, live work, pending input, unsent drafts, scheduled work, separate checkouts, linked work and threads with dependents out of bulk archive. If the safety checks are unavailable, that row stays disabled. Check separate worktrees individually before retiring them.

Keep BB’s **Automations** plugin enabled for archive review. If Superpowers cannot read the schedule list, you’ll see **Can’t check Automations** and the child stays open. The check also uses BB’s thread state, background tasks and archive scope. It cannot establish that code was merged or inspect uncommitted changes in an editor. The owner confirms integration. BB’s check and archive are separate calls. If the reply is ambiguous, processing stops instead of retrying.

## Data and switching back

Folders, history, row preferences and main-chat choices use the Superpowers plugin namespace. A fresh install starts with its own layout. It does not copy another plugin’s settings or folders. Native pins, parent links, history and archives belong to BB and apply to all lists.

In Appearance, choose your previous thread list and navigation to switch back. If you were using Chat Sidebar, its own folders are still there. The settings under **This device** use local browser storage. They do not sync to other devices. Chat Sidebar can stay installed alongside Superpowers. Superpowers adds no provider, memory, skill library, cloud service or scheduled cleanup.

## Development

Run `npm ci`, `npm run typecheck`, `npm test` and `bb plugin build` from the project root. Keep the lockfile. Verify the stock desktop title and rename controls, the compact drawer, and the split view after changing a BB integration. Use synthetic data for screenshots and archive tests.

## Credits

This is an independent adaptation of [Chat Sidebar v0.2.16](https://github.com/seoperin/bb-plugin-chat-sidebar/tree/8a353e8da05c65cb1525510501b94f8c2517375a) by Evgeniy Perin. The original MIT copyright and licence remain in [LICENSE](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for other attributions and [the changelog](CHANGELOG.md) for changes.
