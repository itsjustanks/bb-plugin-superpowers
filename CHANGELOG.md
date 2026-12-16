# Changelog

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
