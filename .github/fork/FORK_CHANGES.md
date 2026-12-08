# Fork changes

The daily upstream merge ([merge-upstream.md](merge-upstream.md)) reads this file. Add one entry per fork
change: what it does, which upstream files it touches, and what must survive a merge. Keep it short.

## Release plumbing (patch 0001)

- `packages/shared/src/cliRelease.ts`: `CLI_RELEASE_REPOSITORY` is `DarkEden-coding/t3code`, so `t3 update`
  and remote service updates read and download the fork's releases. Three tests assert that URL.
- `scripts/install.sh`: default repo is the fork; `T3CODE_RELEASE_REPOSITORY` overrides it.
- Must survive: the fork repo name in both places. If upstream moves the constant, move the fork value with it.

## macOS signing without notarization or passkeys (patch 0002)

- `.github/workflows/release-desktop.yml`: the mac branch signs with `CSC_LINK` + `CSC_KEY_PASSWORD` alone,
  and notarizes without a provisioning profile. Its CLI-archive signing step also accepts an `Apple Development` identity.
- `scripts/build-desktop-artifact.ts`: passkey entitlements only with `T3CODE_MACOS_PROVISIONING_PROFILE`;
  otherwise the hardened-runtime entitlements (`MAC_HARDENED_RUNTIME_ENTITLEMENTS`) are still applied.
- Must survive: a signed mac build with no provisioning profile still succeeds and keeps the camera and mic entitlements.

## Command watchers (`watch` schedule type)

- A scheduled task can poll a shell command and run its prompt only when the output changes.
  Contracts: `packages/contracts/src/scheduledTask.ts` (`ScheduledTaskWatchSchedule`, the shared
  filter union with the `matches` op), `environment.ts` (`commandWatchers` capability), `orchestratorMcp.ts`.
- Server: new `apps/server/src/scheduledTasks/{CommandWatcher,watchDetect,watchState}.ts`; hooks in
  `ScheduledTaskService.ts` (`pollWatch`, `runDueTasks`, upsert, delete, `runNow`), `Schedule.ts`,
  `webhookFilter.ts`, `webhookTemplate.ts` (`renderUntrustedTemplate`), `runtimeLayer.ts`,
  `OrchestratorMcpService.ts` (`requireWatchAccess`), `mcp/toolkits/orchestrator/tools.ts`.
- Clients: `packages/client-runtime/src/scheduledTaskWatch.ts`, web `ScheduledTaskWatchFields.tsx`
  and `ScheduledTasksSettings.tsx`, mobile `ScheduledTaskWatchFields.tsx`, `ScheduledTaskFormRows.tsx`
  and the scheduled tasks screen; i18n in both apps.
- `apps/mobile-nitro` (upstream's trial port) can't edit a watch: `scheduledTaskForm.ts` labels it and a
  save sends the stored schedule back unchanged.
- Must survive: `scheduled_task_watch_state` is created at runtime by `ensureWatchStateTable`, not a
  numbered migration, so upstream migrations can't collide with it. Keep that call in the
  `ScheduledTaskService` layer. If upstream adds its own watch type, keep the fork's until they are
  reconciled by hand.

## Per-thread compaction overrides

- A thread's right-click menu › Compaction sets "Compact when idle" and "Auto-compact after" for that
  thread; agents use `t3_thread_configure`'s `compaction` field. Design: `docs/fork/thread-compaction-overrides.md`.
- Touches: `OrchestrationV2AppThread.compaction` and `thread.metadata.update` in contracts, the resolvers
  `resolveIdleCompaction` and `resolveAutoCompactWindowSetting`, the Claude adapter's query options,
  web `Sidebar.tsx`, `useThreadActionMenu.ts` and the thread MCP handlers.
- Must survive: thread over instance over environment resolution, and a compaction-only update keeps `updatedAt`.

## Retired starred turns

- `runMigrations` in `apps/server/src/persistence/Migrations.ts` ends with `DROP TABLE IF EXISTS turn_stars`,
  which clears the old feature's table (it was created at runtime, never by a numbered migration).
- Must survive: keep the drop as a runtime statement, never a numbered migration, so it can't take
  upstream's next migration id.

## Focus view

- A per-thread switch in the thread details panel (the `focusView` item). On, the timeline shows the user's own
  messages (`resolveUserMessagePresentation` attribution null or guest) and the final reply of each turn.
  Each run of other turns (agent-sent via
  `senderThreadId`/`linkedSender`, scheduled tasks, T3 Code, notifications) folds into one
  "N agent messages hidden" line that opens in place, dimmed. The header shows "Focus · N hidden";
  clicking it turns focus view off.
- Stored as `focusView` on the thread (`OrchestrationV2AppThread`, `OrchestrationV2ThreadShell`) through
  `thread.metadata.update`, like the compaction overrides; a setting-only update keeps `updatedAt`.
  `threadFocusView` capability hides the switch for older servers.
- New files: web `components/focus/*` (the row filter is `focusView.logic.ts`, tested; the switch is
  `ThreadFocusViewPanel.tsx`).
- Small hooks in upstream files: contracts `orchestrationV2.ts`, `environment.ts`; server
  `Orchestrator.ts` (metadata update), `ProjectionStore.ts` (two shell mappers), `ServerEnvironment.ts`;
  client-runtime `operations/commands.ts`; web `MessagesTimeline.logic.ts` (row union, `focus` mark,
  `isRowUnchanged` case), `MessagesTimeline.tsx` (wraps `useStableRows`, renders the divider and mark),
  `ChatView.tsx` (one prop), `ChatHeader.tsx` (pill), `ThreadDetailsPanel.tsx` and `threadDetailsItems.ts`
  (the `focusView` item).
- Must survive: the filter runs on the timeline's final rows, after `useStableRows`, so upstream row
  derivation stays untouched. If upstream adds row kinds, they pass through unchanged.

## Compose links in the browser panel

- A page in a preview tab can link to `t3-compose:?text=<url-encoded text>`. Clicking it (mouse or Enter)
  puts the text in the composer of the thread that owns the tab: at the caret, or appended to the
  draft if that composer isn't open, and focuses it. It never sends. Plain text only, up to 2,000
  characters. Pages on `localhost`, `127.0.0.1` and `[::1]` are trusted; other origins must be listed
  in Settings › Browser › Message box links (client setting `browserComposeLinkOrigins`, exact origins).
- Gate: only a trusted click counts, read in a world page script can't reach. Desktop: `PickPreload.ts`
  cancels the click and sends `preview:compose-link`; `Manager.ts` drops it from subframes or within
  5 s of the agent's own press on the page (`agentPressedPage`; `agentLedPage` also counts the server's
  page reads after a load), then emits `desktop:preview-compose-link`. Server runtime: `ServerBrowser.ts`
  installs `COMPOSE_LINK_SCRIPT` and reads it after the controlling viewer's own left click or Enter,
  pushing a `compose` stream message. `t3-compose:` is denied for `window.open` and the openExternal
  prompt (`BrowserSession.ts`), so it never navigates or reaches the OS.
- Shared parsing and the origin check: `packages/shared/src/composeLink.ts`. Web: `browser/composeLink.ts`
  checks the origin and calls the draft store's new `insertText` (ChatComposer registers a text
  insertion handler next to the context one). Entry points: `ElectronBrowserHost.tsx`, `ServerBrowserSurface.tsx`.
- Proof on the desktop runtime: `scripts/desktop-compose-link-e2e.ts` (Fork CI) launches the built app,
  clicks a link in a local thread's tab and in a paired remote environment's tab, and checks each composer.
  The guest preload must bundle every `@t3tools/*` import (`apps/desktop/vite.config.ts`): a sandboxed
  preload can only require `electron`, and one unbundled import silently kills the whole preload.
- Not supported: compose links in subframes, on mobile, or clicked by a web viewer of a desktop-hosted tab
  (the desktop's own composer gets them).

## Fork-only files (always keep the fork's version)

- `.github/workflows/fork-*.yml`, `.github/fork/**`, `scripts/disable-upstream-workflows.sh`
