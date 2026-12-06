# Fix Dev Server Status Reverting to "Starting…" After Rescan

Branch: `fix-server-status-revert-starting`
Linear project: [Dev Launcher](https://linear.app/reid-kimball/project/dev-launcher-aca3b8c61ee3)
Issues: [REI-840](https://linear.app/reid-kimball/issue/REI-840/fix-dev-server-status-card-reverting-to-starting-after-rescan)

## Root cause

When a service starts in `ProcessManager.startService()` (`server/src/processManager.ts`), the method fetches `project` and `service` references from `this.projects` and closes over those exact object references inside its asynchronous callbacks:

- `handle.promoteTimer` (`setTimeout`, 1500 ms)
- `wireStream` → `handleOutputLine()` (`stdout` / `stderr` URL & port-conflict detection)
- `findProcessOnPort().then(...)` (async port-conflict resolution)
- `child.on('error')` and `child.on('exit')`
- Post-`await` cleanup in `stopService()`

If `syncDiscoveredProjects()` runs while a service is still in `status: 'starting'` (for example, triggered 750 ms after startup by `watchRootFolders()` when a dev server like Vite/npm touches files in the watched root, or by a manual Rescan / Settings save), `syncDiscoveredProjects()` replaces `this.projects` with brand-new cloned `ProjectState` and `ServiceState` objects copying the current `'starting'` state (and `detectedUrl: undefined`).

When `promoteTimer` or `handleOutputLine` subsequently fires (e.g., Vite printing `Local: http://localhost:5173/`), those closures mutate and emit the **stale, detached** `project`/`service` objects—so the UI briefly shows the service as started (`localhost:5173`, green dot). Seconds later, when the 5-second `pollTelemetry()` interval (or another snapshot) reads the **current** entry from `this.projects`, that entry is still stuck at `status: 'starting'` with `detectedUrl: undefined`, causing the UI card to flip back to a blinking yellow dot and `Starting…` chip while still ticking uptime and RAM telemetry.

The same stale-reference bug also causes `child.on('exit')` / `child.on('error')` / `stopService()` after a rescan to mutate detached objects instead of the live `this.projects` entry.

## Approved behavior

1. **Status and detected URL survive rescans during startup and runtime:** Starting any dev server (e.g., Vite, Next.js, FastAPI, Node) transitions its card to running (solid green dot + clickable `localhost:PORT ↗` chip) and never reverts back to a blinking yellow dot / `Starting…` when `syncDiscoveredProjects()` or `pollTelemetry()` runs.
2. **Lifecycle events always mutate live state:** `promoteTimer`, `handleOutputLine` (URL detection & port-conflict lookup), `child.on('error')`, `child.on('exit')`, `cleanupHandle`, and `stopService` always resolve the current `ProjectState` and `ServiceState` from `this.projects` and ignore stale handles that have already been replaced.
3. **Active runtime metadata preserved across rescans:** `syncDiscoveredProjects()` preserves `portConflict` alongside existing runtime fields for active handles and retains any actively running service if a transient discovery scan omits it.

## Scope boundaries

- **In scope:** Fixing stale closure mutations and runtime-field preservation in `server/src/processManager.ts`, adding regression tests in `server/test/processManager.test.ts` reproducing rescan-during-startup + telemetry poll + post-rescan exit/stop, and rebuilding the Windows desktop installer (`release/Dev Launcher Setup 2.0.0.exe`).
- **Out of scope:** Changing `LogConsole` log-level classification, changing `watchRootFolders` debounce semantics, or modifying frontend card rendering (which already renders `ServiceState` faithfully).

## Implementation

- `server/src/processManager.ts`:
  - Add `serviceName` to `RunningHandle` so log emission always has a valid service name.
  - Add a `getLiveService(projectId, serviceId)` helper that resolves the current `ProjectState` and `ServiceState` directly from `this.projects`.
  - Update `promoteTimer`, `wireStream` / `handleOutputLine`, `findProcessOnPort().then(...)`, `child.on('error')`, `child.on('exit')`, `cleanupHandle`, `stopService`, `startProject`, and `stopProject` to always look up live `this.projects` state via `getLiveService` and guard state mutations with `this.handles.get(key) === handle`.
  - Clear `handle.promoteTimer` immediately when `handleOutputLine` promotes a service to `'running'`.
  - Preserve `portConflict` and any active running services in `syncDiscoveredProjects()`.
- `server/test/processManager.test.ts`:
  - Add regression tests verifying:
    1. Calling `syncDiscoveredProjects()` while a service is `starting`, followed by URL detection and `pollTelemetry()`, keeps `status === 'running'` and `detectedUrl` intact (both in emitted events and `getSnapshot()`).
    2. Calling `syncDiscoveredProjects()` while a service is `starting`, followed by `promoteTimer` (1500 ms) and `pollTelemetry()`, keeps `status === 'running'` without reverting to `'starting'`.
    3. Calling `syncDiscoveredProjects()` while a service is running, followed by unexpected exit or `stopService()`, updates the live `this.projects` entry cleanly to `'stopped'` / `'error'`.

## Verification

- `npm run typecheck` — 0 TypeScript errors across `server/`, `client/`, and `electron/`.
- `npm test` — full Vitest suite including the new regression tests in `server/test/processManager.test.ts`.
- `npm run build` — production client, server, and Electron builds.
- `npx electron-builder --win` — rebuilds `release/Dev Launcher Setup 2.0.0.exe` for desktop manual verification.

## Results

- `npm run typecheck` — passed (0 errors across `server/`, `client/`, and `electron/`).
- `npm test` — 6 test files, 22/22 tests passed (including 2 new regression tests in `server/test/processManager.test.ts` reproducing rescan-during-startup + URL detection + `pollTelemetry()`, and rescan-during-startup + `promoteTimer` + unexpected exit).
- `npm run build` — passed (`client/dist`, `server/dist`, `electron/dist`).
- `npx electron-builder --win` — built `release/Dev Launcher Setup 2.0.0.exe`.
- `git diff --check` — passed (0 whitespace issues).
- Limitations: Interactive verification in the installed Windows Electron desktop app against a live project (e.g., `chew-food-coach`) remains for Reid's manual testing.

## Manual testing

### Install updated build

1. Right-click the Dev Launcher System Tray icon and click **Quit Dev Launcher**.
2. Run the updated installer from this branch:

```powershell
& "C:\Users\Reid\Documents\Programming\dev launcher\release\Dev Launcher Setup 2.0.0.exe"
```

3. Launch **Dev Launcher**.

### Verify Vite / dev server card stays running across rescans and telemetry ticks

4. Select a Vite project (such as **chew-food-coach**) in the left sidebar.
5. Click **Start** in the project header (or toggle the **vite** switch ON).
6. Watch the **vite (Vite)** status card for at least 15–20 seconds (through URL detection and multiple 5-second telemetry updates):
   - Confirm the status dot turns solid green (not blinking yellow).
   - Confirm the bottom-left chip displays the clickable `localhost:5173 ↗` link (or the detected port) and does **not** flip back to `Starting…`.
   - Confirm uptime and RAM telemetry (e.g., `15s · 138 MB`) continue updating normally while the card remains green with the `localhost:PORT ↗` link.
7. While **chew-food-coach** is running, click **Settings** in the top-right header, click **Rescan** in the **Auto-Discovery Watcher Active** row, wait for **Rescan complete.**, and click **Close** (or press `Esc`).
8. Confirm the **vite (Vite)** status card remains solid green with its clickable `localhost:5173 ↗` link and continues updating uptime/RAM without reverting to `Starting…`.
9. Click **Stop** in the project header and confirm the **vite (Vite)** card transitions cleanly to `Stopped` with the switch OFF.

## Handoff

- **Status:** **`Done`** (shipped and merged to `main`)
- **Pull Request:** [#4](https://github.com/ReidKimball/Dev-Launcher/pull/4) (`MERGED`)
- **Merge Commit:** `448ad525bacc90b1023df3e78c8ac53e9005c0f6` (`448ad52`)
- **Linear Issue:** [REI-840](https://linear.app/reid-kimball/issue/REI-840/fix-dev-server-status-card-reverting-to-starting-after-rescan) — verified **`Done`**
- **Branch Cleanup:** `fix-server-status-revert-starting` deleted locally and on `origin`.
- **Windows Installer:** `C:\Users\Reid\Documents\Programming\dev launcher\release\Dev Launcher Setup 2.0.0.exe`
