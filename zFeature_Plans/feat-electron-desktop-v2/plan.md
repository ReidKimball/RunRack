# Dev Launcher v2: Electron Desktop App, System Tray, Rogue Port Killer & Service Editor

Branch: `feat-electron-desktop-v2`
Linear project: [Dev Launcher](https://linear.app/reid-kimball/project/dev-launcher-aca3b8c61ee3)
Issues: [REI-830](https://linear.app/reid-kimball/issue/REI-830/dev-launcher-v2-electron-desktop-app-system-tray-rogue-port-killer-and)

## Approved behavior

1. **Standalone Electron Desktop App + System Tray + Native Installer:**
   - Launches directly as a native Windows desktop app with zero terminal window (`npm run desktop` locally, or installed via `release/Dev Launcher Setup 2.0.0.exe`).
   - Enforces single-instance behavior, hides to the System Tray on window close, shows live active-server count in the tray tooltip & menu (`Open Dev Launcher`, `Stop All Servers`, `Launch at Login`, `Quit Dev Launcher`), opens `localhost` links in the default browser, and stops all spawned dev servers cleanly on `Quit`.
   - Includes cross-platform `electron-builder.yml` configured for Windows (`.exe`), macOS (`.dmg`), and Linux (`.AppImage`/`.deb`).
2. **Launch at Login:**
   - Persisted `launchAtLogin` boolean in `LauncherSettings` with a toggle in **Settings** (synced with Electron `app.setLoginItemSettings` when running as the packaged Electron desktop app).
3. **Rogue Port Killer (Progressive Disclosure):**
   - `GET /api/ports` scans listening TCP ports across the machine (excluding system PIDs and Dev Launcher itself), showing process name, PID, and whether Dev Launcher manages it.
   - `POST /api/ports/:pid/kill` safely terminates a rogue process tree.
   - Automatic `EADDRINUSE` detection on server cards shows an inline amber conflict bar with **`Kill & Retry`**.
   - On-demand **Active Ports** inspector available via **`Ctrl+K`** (typing `ports`) or the **Active Ports** tab inside **Settings**—zero permanent sidebar bloat.
4. **In-App Service Editor (Progressive Disclosure):**
   - Subtle pencil icon (`Edit services`) in the project header opens **Edit Services** modal to edit any service's name, framework, command, cwd, or expected port, add new services (`Add Service`), remove services, or **Reset to Auto-Detected**.
   - Stored in `<dataDir>/overrides.json` so user project repositories stay completely clean.

## Scope boundaries

- **In scope:** Electron desktop wrapper, System Tray, Windows NSIS installer build (`dist:win`), cross-platform builder config, Launch at Login setting, Rogue Port Killer (`EADDRINUSE` card banner + Active Ports view), In-App Service Editor with non-invasive `overrides.json` persistence, automated tests, and live visual validation.
- **Out of scope (deferred to Pro/future releases):** Paid license/checkout flows, macOS notarization/Apple Developer signing, local `.localhost` HTTPS reverse proxy, `.env` profile vault, and workspace profile switching.
- **Compatibility:** Preserves `npm run dev` / `npm start` browser/PWA workflows alongside the Electron desktop app; keeps existing `config.json` files 100% backwards-compatible.

## Implementation

Full architectural specification is in [architecture.md](file:///C:/Users/Reid/Documents/Programming/dev%20launcher/zFeature_Plans/feat-electron-desktop-v2/architecture.md).

- **Shared Contract (`shared/types.ts`):** Added `PortConflict`, `ListeningPort`, `hasCustomOverrides`, `source: 'override'`, and `launchAtLogin`.
- **Backend (`server/src/`):**
  - `overrides.ts` & `discovery.ts`: Non-invasive per-project service overrides in `<dataDir>/overrides.json`, taking top precedence over auto-discovery with clean reset support.
  - `portScanner.ts` & `processManager.ts`: Cross-platform listening TCP port scanner (`netstat`/`Win32_Process` on Windows, `lsof` on macOS/Linux), safe process-tree terminator, and live `EADDRINUSE` conflict attachment.
  - `routes.ts`, `config.ts`, `index.ts`: Added `GET /api/ports`, `POST /api/ports/:pid/kill`, `PUT /api/projects/:id/services`, `DELETE /api/projects/:id/services/overrides`, `launchAtLogin` persistence, and configurable `clientDistDir`/`onSettingsChanged` hooks for Electron.
- **Electron Desktop Shell (`electron/`, `build/`, `electron-builder.yml`):**
  - `electron/main.ts` & `electron/tsconfig.json`: Single-instance lock, in-process Express/ProcessManager server, native `BrowserWindow`, System Tray with live running-count menu, close-to-tray behavior, `shell.openExternal` for `localhost` links, `app.setLoginItemSettings` sync, and graceful server shutdown on `Quit`.
  - `build/icon.ico`, `build/icon.png`, `build/tray-icon.png`: Multi-resolution emerald wireframe icons for Windows installer, taskbar, and System Tray.
- **Frontend Progressive-Disclosure UI (`client/src/`):**
  - `ServiceEditorModal.tsx` + subtle pencil icon button in `ProjectStage.tsx`.
  - `ServerCard.tsx`: Inline amber `EADDRINUSE` banner + **Kill & Retry** button.
  - `SettingsModal.tsx`: Clean **General** | **Active Ports** tabs + **Launch at Login** switch.
  - `CommandPalette.tsx`: Type `ports` / `kill` to jump straight into **Active Ports**.

## Verification

- `npm run typecheck` — TypeScript strict check across `server/`, `client/`, and `electron/`.
- `npm test` — Full Vitest suite (5 test files, 16 tests including `overrides.test.ts` and real Windows rogue-listener port detection + kill in `portScanner.test.ts`).
- `npm run build` — Production Vite client, server TypeScript, and Electron main TypeScript builds.
- `npx electron-builder --win` — Real standalone Windows NSIS installer (`release/Dev Launcher Setup 2.0.0.exe`) and unpacked app (`release/win-unpacked/Dev Launcher.exe`).
- Visual browser validation of v2 main canvas, **Edit Services** modal, **Settings → General** (with native IDE icons + **Launch at Login**), and **Settings → Active Ports**.

## Results

- **Automated checks (all passing):**
  - `npm run typecheck` — passed (0 errors across `server/`, `client/`, and `electron/`).
  - `npm test` — 5 test files, **16/16 tests passed** (including real Windows rogue port detection & termination and non-invasive service override save/reset).
  - `npm run build` — passed (`client/dist`, `server/dist`, and `electron/dist`).
  - `npx electron-builder --win` — passed, generating `release/Dev Launcher Setup 2.0.0.exe` and `release/win-unpacked/Dev Launcher.exe`.
- **Visual validation:** Verified v2 main canvas (preserving calm V5 layout with Reid's custom `T3 Code` icon + subtle `Edit services` pencil button), **Edit Services** modal, **Settings → General** (all 7 native IDE icons + **Launch at Login** toggle), and **Settings → Active Ports** (live listening ports + Kill buttons) with 0 console errors.
- **Limitations / Remaining for Reid:**
  - Interactive Windows System Tray icon click, close-to-tray hide/restore, NSIS installer wizard (`Dev Launcher Setup 2.0.0.exe`), and **Launch at Login** across a real Windows reboot must be verified on Reid's visible desktop (`WinSta0\Default`).
  - Note: When switching from the local dev repo to the packaged Electron app (`Dev Launcher Setup 2.0.0.exe`), settings live in `%APPDATA%\Dev Launcher` (so your custom IDE/root folders can be set once in the installed app, or copied from `.dev-launcher-data\config.json`).

## Manual testing

### Install or launch the standalone Electron desktop app (no terminal required)

1. If you still have the old `npm start` PowerShell window open on port `4111`, stop it (`Ctrl+C`) so the desktop app owns port `4111`.
2. Either install the real Windows desktop app by double-clicking:

```powershell
C:\Users\Reid\Documents\Programming\dev launcher\release\Dev Launcher Setup 2.0.0.exe
```

   *(Or test directly from the repo without installing via `cd "C:\Users\Reid\Documents\Programming\dev launcher"; npm run desktop`.)*
3. Launch **Dev Launcher** from your Desktop or Start Menu shortcut. Confirm the standalone desktop window opens directly with **no terminal window** and your projects load automatically.

### Verify System Tray & Close-to-Tray

4. Start any project (e.g., click the Play button next to `financial-copilot`). Confirm it appears under **RUNNING · 1** and click its `localhost:PORT ↗` chip to verify it opens in your default web browser (not inside the Electron window).
5. Click the window **Close (`X`)** button in the top-right corner. Confirm the window hides cleanly while your dev server stays running.
6. Look in the Windows System Tray (bottom-right taskbar chevron if collapsed), hover over the green hexagon **Dev Launcher** icon, and confirm the tooltip shows the running server count (e.g., `Dev Launcher · 2 running`).
7. Right-click the tray icon and confirm the menu shows **Open Dev Launcher**, the live running count, **Stop All Servers**, **Launch at Login**, and **Quit Dev Launcher**.
8. Click **Open Dev Launcher** to restore the window.

### Verify In-App Service Editor (Progressive Disclosure)

9. Select a stopped project (e.g., `3d-gut-report`) and click the subtle **Edit services** pencil icon (`✎`) to the right of your IDE button in the project header.
10. In **Edit Services**, click **Add Service**, enter Name `helper`, Framework `Node`, Command `node -e "console.log('hello')"`, and click **Save Services**.
11. Confirm a second **helper** server card appears for `3d-gut-report` and confirm `git status` inside `3d-gut-report` is untouched.
12. Click the **Edit services** pencil icon again and click **Reset to Auto-Detected**. Confirm `3d-gut-report` returns to its single auto-detected `vite` service.

### Verify Rogue Port Killer & Launch at Login

13. Press `Ctrl+K`, type `ports`, and click **Inspect Active Ports & Kill Rogue Processes**.
14. Confirm **Settings** opens directly to the **Active Ports** tab displaying listening TCP ports with their process names, PIDs, and **Kill** buttons.
15. Switch to the **General** tab, toggle **Launch at Login** ON, and click **Save Changes**. Confirm the setting persists after reopening **Settings**.
16. Right-click the System Tray icon and click **Quit Dev Launcher**. Confirm any running dev servers are stopped cleanly and the tray icon exits.

## Handoff

- **Status:** Shipped and merged to `main`.
- **Pull Request:** [#1](https://github.com/ReidKimball/Dev-Launcher/pull/1) (`MERGED`)
- **Merge Commit:** `c8afc05ba19c8fc5761a1df8999fb0d35a426158` (`c8afc05`)
- **Linear Issue:** [REI-830](https://linear.app/reid-kimball/issue/REI-830/dev-launcher-v2-electron-desktop-app-system-tray-rogue-port-killer-and) — verified **`Done`**
- **Branch Cleanup:** `feat-electron-desktop-v2` deleted locally and on `origin`.
- **Windows Installer:** `C:\Users\Reid\Documents\Programming\dev launcher\release\Dev Launcher Setup 2.0.0.exe` (118.8 MB)
