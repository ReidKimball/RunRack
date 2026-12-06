# Dev Launcher Local Web Dashboard PWA (V5 Workbench)

Branch: `feat-dev-launcher-pwa`
Linear project: [Dev Launcher](https://linear.app/reid-kimball/project/dev-launcher-aca3b8c61ee3)
Issues: [REI-829](https://linear.app/reid-kimball/issue/REI-829/build-dev-launcher-local-web-dashboard-pwa-v5-workbench)

## Approved behavior

1. **Auto-discovery across Reid's Programming folder:** Automatically scans `C:\Users\Reid\Documents\Programming` (and any extra folders configured in Settings) to detect runnable single-server and multi-server projects (`package.json` including `dev:*` split scripts, `frontend`/`backend` sub-projects, Python entrypoints, `mprocs.yaml`, and optional `dev-launcher.json`), watching for newly created folders automatically.
2. **Version 5 Workbench UI + Single Destination-Action Theme Toggle:**
   - Slim top header with `Dev Launcher` logo, `Search or launch... Ctrl K` command palette trigger, a **single Light/Dark toggle button** (Sun icon in dark mode to switch to light; Moon icon in light mode to switch to dark, with explicit tooltip and `localStorage` persistence), and a **Settings** button.
   - Left sidebar displaying **`RUNNING · N`** once (single source of truth) with the global **`Stop All`** button anchored directly beside it, running project rows with `running/total` badges, and a clean **`PROJECTS`** list with **no port badges** and one-click Play buttons.
   - Right project stage with project title, stack badge, monospace path, clearly separated **`Restart`** and **`Stop`** buttons (or **`Start`** when stopped), **`Open Folder`** (Windows Explorer), and **`VS Code`** actions.
   - Per-server control cards with emerald active top-border accents, tactile ON/OFF switches, unambiguous single clockwise restart icon (`↻`), clickable `localhost:PORT ↗` chips, and live uptime + memory telemetry.
   - Collapsible docked live console with `All` and per-service tabs, `Clear`, `Copy`, and real-time SSE streaming.
3. **Clean Windows Process Management:** Starting, restarting, and stopping individual services, whole projects, or all projects cleanly kills full Windows process trees (`taskkill /T /F /PID`) so no orphaned servers hold ports.
4. **Installable Desktop PWA:** Valid `manifest.webmanifest`, service worker, and crisp app icons served from `http://localhost:4111` so Edge/Chrome can install Dev Launcher as a standalone desktop window.

## Scope boundaries

- **In scope:** Local Windows 11 Node/TS server + React/Vite PWA, auto-discovery, live SSE process/log management, `Open Folder` & `VS Code`, `Ctrl+K` command palette, Settings modal (root folders + manual rescan + PWA install tip), Light & Dark themes, automated backend tests, and visual browser validation.
- **Out of scope (deferred):** Remote machine SSH orchestration, Docker Compose container GUI controls, Git branch switching, or system-tray native wrapper.
- **Compatibility:** Runs locally on Node.js 24+ on Windows 11 bound strictly to `127.0.0.1:4111`. Never mutates user project repositories.

## Implementation

Full architectural specification is documented in [architecture.md](file:///C:/Users/Reid/Documents/Programming/dev%20launcher/zFeature_Plans/feat-dev-launcher-pwa/architecture.md).

- **Shared Contract:** `shared/types.ts` — canonical REST and SSE types (`ProjectState`, `ServiceState`, `LogEntry`, `LauncherSettings`, `ServerEvent`).
- **Backend Daemon (`server/src/`):**
  - `config.ts`: Persistent settings store in `.dev-launcher-data/config.json` and `~/...` display path formatter.
  - `discovery.ts`: Multi-strategy project/service auto-discovery (`dev-launcher.json` > `mprocs.yaml` > root `package.json` with `concurrently` + `dev:*` smart split > `frontend`/`backend` sub-projects > Python `.venv` entrypoints) + debounced `fs.watch`.
  - `processManager.ts`: Cross-platform `shell: true` spawn, ANSI stripping, live port/URL sniffing, `taskkill /PID <pid> /T /F` Windows tree termination, PowerShell CIM process-tree RAM telemetry polling, and 500-line ring-buffered log hub.
  - `systemActions.ts`: Windows Explorer (`explorer.exe`) and VS Code (`code`) openers.
  - `routes.ts` & `index.ts`: Express REST API, SSE `/api/events`, static `client/dist` serving with SPA fallback on `127.0.0.1:4111`.
- **Frontend PWA (`client/`):**
  - `public/manifest.webmanifest`, `public/sw.js`, `public/icon.svg`, `public/icon-192.png`, `public/icon-512.png`.
  - `src/index.css`: Exact V5 Dark Obsidian and Swiss Light theme CSS custom properties.
  - `src/api.ts`: Typed API client and auto-reconnecting SSE subscriber.
  - `src/components/`: `TopBar.tsx`, `Sidebar.tsx`, `ProjectStage.tsx`, `ServerCard.tsx`, `LogConsole.tsx`, `CommandPalette.tsx`, `SettingsModal.tsx`.
  - `src/App.tsx` & `src/main.tsx`: Master-detail state, theme persistence, `Ctrl+K` hotkey, and production service worker registration.

## Verification

- `npm run typecheck` — TypeScript strict check across `server/`, `client/`, and `shared/`.
- `npm test` — Vitest suite (`server/test/discovery.test.ts` + `server/test/processManager.test.ts`).
- `npm run build` — Production Vite client bundle + server TypeScript build.
- Live browser validation at `http://localhost:4111` across Dark Mode, Light Mode, Command Palette, Settings Modal, real multi-server launch (`financial-copilot`: Express `:8787` + Vite `:5174`), live RAM/uptime telemetry, SSE logs, and `Stop All` cleanup.

## Results

- **Automated checks (all passing):**
  - `npm run typecheck` — passed with 0 errors.
  - `npm test` — 2 test files, 5 tests passed (including real Windows process spawn, stdout port detection, log capture, and `taskkill /T /F` port release verification).
  - `npm run build` — passed (`client/dist` built in 2.37s + `server/dist` compiled cleanly).
  - PWA endpoint check — `/manifest.webmanifest`, `/sw.js`, `/icon.svg`, `/icon-192.png`, `/icon-512.png`, and `/api/health` all verified `200 OK`.
- **Visual & Interactive Browser Validation (2 iterations):**
  - **Iteration 1:** Verified 26 real projects auto-discovered under `C:\Users\Reid\Documents\Programming`. Launched `financial-copilot` from the `Ctrl+K` Command Palette, verified both `server (Express)` (`localhost:8787`, `320 MB`) and `client (Vite)` (`localhost:5174`, `223 MB`) ran live with emerald top card borders, tactile ON switches, `RUNNING · 1` + `Stop All` in the sidebar, separated `Restart` and `Stop` buttons, and live streaming logs. Verified Light Mode switch, Settings modal, and `Stop All` cleanly returning to `RUNNING · 0`.
  - **Iteration 2 polish:** Fixed `"1 projects"` singularization in `CommandPalette.tsx`, changed log line wrapping from `break-all` to `break-words` in `LogConsole.tsx`, added `Esc` close handler to `SettingsModal.tsx`, and added hover backgrounds to `Open Folder` / `VS Code`. Rebuilt and verified theme persistence across reload with zero console errors.
- **Limitations / Remaining for Reid:**
  - `Open Folder` and `VS Code` OS shell triggers were implemented and wired to `/api/projects/:id/open-folder` and `/api/projects/:id/open-vscode` but not clicked during headless verification to avoid popping Explorer/VS Code windows unexpectedly.
  - Chrome/Edge desktop PWA installation (`Install Dev Launcher` in the browser address bar) must be clicked directly in your desktop Edge/Chrome browser.
  - No Git remote (`origin`) is configured for `C:\Users\Reid\Documents\Programming\dev launcher` yet, so commits are local on branch `feat-dev-launcher-pwa` until a GitHub repository is added.

## Manual testing

### Open the app (in your normal Windows desktop session)

1. Start Dev Launcher from **your own** Windows PowerShell terminal (so **Open Folder** and **VS Code** spawn on your visible desktop rather than an agent sandbox desktop), OR double-click `start-dev-launcher.vbs` in `C:\Users\Reid\Documents\Programming\dev launcher` to run it silently in the background:

```powershell
cd "C:\Users\Reid\Documents\Programming\dev launcher"
npm start
```

2. Open `http://localhost:4111` in Microsoft Edge or Google Chrome (or open your installed **Dev Launcher** PWA window and press `Ctrl+R`). Verify the page loads in Dark Mode with your auto-discovered projects under **PROJECTS** (and no port badges in that list).

### Verify single Light/Dark mode button and persistence

3. In the top-right header, hover over the single Sun icon button next to **Settings** and confirm the tooltip reads **Switch to light mode**.
4. Click the Sun icon button. Confirm the UI switches cleanly to Swiss Light Mode and the button icon changes to a Moon icon with tooltip **Switch to dark mode**.
5. Reload the browser page (`Ctrl+R`). Confirm Light Mode persists across reload.
6. Click the Moon icon button to return to Dark Mode.

### Launch and control a multi-server project via Command Palette

7. Press `Ctrl+K` (or click **Search or launch...** in the top header).
8. Type `financial` in the search box. Confirm `financial-copilot` appears with `Express · Vite` and `1 project` in the bottom-right footer.
9. Click **Start** on the `financial-copilot` row. Confirm the modal closes, `financial-copilot` moves under **RUNNING · 1** with a `2/2` badge, and **Stop All** appears on the right side of the **RUNNING · 1** header.
10. In the right stage, confirm both **server (Express)** and **client (Vite)** cards show green top border accents, green ON switches, clickable `localhost:PORT ↗` links, and live uptime/MB telemetry, and confirm live output streams in the console below.
11. Click the **client** tab in the console header to filter logs to Vite only, then click **Copy** and confirm it briefly shows **Copied**.
12. Click the single clockwise restart arrow (`↻`) on the **client** card and confirm only the client service restarts cleanly.
13. Click **Stop All** on the **RUNNING · 1** sidebar header. Confirm both services stop cleanly and the sidebar returns to **RUNNING · 0** with **No active servers**.

### Verify OS shortcuts, configurable Default IDE, Settings, and PWA installation

14. In the `financial-copilot` header, click **Open Folder** and confirm Windows Explorer opens `C:\Users\Reid\Documents\Programming\financial-copilot`.
15. Click **Settings** in the top-right header. Under **DEFAULT IDE**, confirm your installed IDEs (e.g., **VS Code**, **Antigravity**, **Antigravity IDE**, **Devin**, **Cursor**, **Windsurf**, **Kiro**) display their native Windows app icons and green detected dots alongside **Custom IDE**.
16. Select **Antigravity** (or **Devin** / **Custom IDE**), click **Save Changes**, and press `Esc` to close Settings. Confirm the project header button updates to both the selected IDE's native app icon and name.
17. Click the updated IDE button in the project header and confirm the selected IDE launches with the project folder.
18. Reopen **Settings**, confirm `C:\Users\Reid\Documents\Programming` is listed under **PROJECT ROOT FOLDERS**, and press `Esc` to close.
19. In Edge or Chrome's address bar at `http://localhost:4111`, click the **Install Dev Launcher** icon to install it as a standalone desktop PWA window.

## Handoff

- **Branch:** `feat-dev-launcher-pwa` (local commit — no GitHub `origin` remote configured yet).
- **Linear Issue:** [REI-829](https://linear.app/reid-kimball/issue/REI-829/build-dev-launcher-local-web-dashboard-pwa-v5-workbench) moved to **In Review** with synchronized manual test steps.
- **Live Daemon:** Running locally on `http://localhost:4111` ready for review.
