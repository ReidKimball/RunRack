# Dev Launcher v2 Desktop App — System Architecture

- **Linear Issue:** [REI-830](https://linear.app/reid-kimball/issue/REI-830/dev-launcher-v2-electron-desktop-app-system-tray-rogue-port-killer-and)
- **Linear Project:** [Dev Launcher](https://linear.app/reid-kimball/project/dev-launcher-aca3b8c61ee3)
- **Branch:** `feat-electron-desktop-v2`

---

## 1. Desktop Architecture (Electron + In-Process Node Daemon)

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Electron Main Process (electron/main.ts)                               │
│  ├── Single-Instance Lock (focuses existing window on re-launch)        │
│  ├── BrowserWindow (loads http://127.0.0.1:<port>, external URLs -> OS) │
│  ├── System Tray (live count tooltip, Stop All, Launch at Login, Quit)  │
│  ├── OS Login Item Sync (app.setLoginItemSettings)                      │
│  └── In-Process Express + ProcessManager Daemon (server/dist/...)       │
│      ├── Project Discovery + Overrides (.dev-launcher-data/overrides)   │
│      ├── ProcessManager (EADDRINUSE detector + taskkill /T /F)          │
│      └── PortScanner (listening TCP ports + safe rogue process killer)  │
└─────────────────────────────────────────────────────────────────────────┘
```

### Key Lifecycle Guarantees
- **Zero Terminal Required:** Clicking the desktop/taskbar icon launches Electron directly, which boots the Express/SSE backend in-process on `127.0.0.1:4111` (auto-selecting a free port only if `4111` is already occupied by something else).
- **Close-to-Tray:** Clicking `X` hides the window to the Windows System Tray so active dev servers keep running uninterrupted. Clicking the tray icon (or re-opening Dev Launcher from Start/taskbar) restores and focuses the window immediately.
- **Clean Shutdown:** Choosing **Quit Dev Launcher** from the System Tray menu cleanly calls `processManager.shutdown()` (`taskkill /T /F` on every running server) before exiting.
- **Data Persistence:** Packaged Electron builds store `config.json` and `overrides.json` in `app.getPath('userData')` (`%APPDATA%\Dev Launcher`) so settings survive app upgrades; local dev/CLI runs keep using `.dev-launcher-data/`.
- **Cross-Platform Packaging (`electron-builder.yml`):** Configured for Windows NSIS installer (`Dev Launcher Setup 2.0.0.exe`), macOS `.dmg`, and Linux `.AppImage` / `.deb`.

---

## 2. Rogue Port Killer (`server/src/portScanner.ts`)

### Scanning
- **Windows:** Parses `netstat -ano -p tcp` (`LISTENING` state on IPv4/IPv6) joined with a single PowerShell `Get-CimInstance Win32_Process` call to resolve `processName` and `commandLine`.
- **macOS / Linux:** Uses `lsof -nP -iTCP -sTCP:LISTEN` for cross-platform parity.
- **Filtering & Safety:** Excludes Windows system PIDs (`0`, `4`), Dev Launcher's own PID (and Electron helper PIDs), and flags `managedByLauncher: true` for ports owned by active services in `ProcessManager`.

### Automatic `EADDRINUSE` Conflict Detection
- When a service's stdout/stderr matches `EADDRINUSE`, `address already in use`, or `port <N> is already in use`, `ProcessManager` extracts the port number, queries `findProcessOnPort(port)`, and attaches `portConflict: { port, pid, processName }` to `ServiceState`.
- In `ServerCard.tsx`, `portConflict` renders a subtle inline amber banner (`Port 5173 in use by node.exe (PID 14208)  [Kill & Retry]`). Clicking **Kill & Retry** calls `POST /api/ports/:pid/kill` followed by `POST /api/projects/:id/services/:serviceId/start`.

### On-Demand Port Inspector (Zero Sidebar Clutter)
- `GET /api/ports` and `POST /api/ports/:pid/kill` power an on-demand **Active Ports** view inside **Settings** (second tab) and directly reachable from **`Ctrl+K`** (typing `ports` shows a quick action `Inspect Active Ports & Kill Rogue Processes`).

---

## 3. In-App Service Editor (`server/src/overrides.ts`)

- **Non-Invasive Storage:** Saves per-project service overrides in `<dataDir>/overrides.json`, keyed by normalized project path:
  ```json
  {
    "C:\\Users\\Reid\\Documents\\Programming\\financial-copilot": {
      "services": [
        { "id": "server", "name": "server", "framework": "Express", "command": "npm run dev:server", "cwd": "...", "expectedPort": 8787 },
        { "id": "client", "name": "client", "framework": "Vite", "command": "npm run dev:client", "cwd": "...", "expectedPort": 5173 }
      ]
    }
  }
  ```
- **Zero Git Pollution:** Never writes files into the user's project repositories.
- **Discovery Precedence:** `overrides.json` > `dev-launcher.json` > `mprocs.yaml` > auto-discovery. Sets `hasCustomOverrides: true` on `ProjectState` so the editor shows a **Reset to Auto-Detected** button.
- **Progressive Disclosure UI (`ServiceEditorModal.tsx`):** Triggered solely by a subtle pencil (`✎`) icon button in the project header (beside `Open Folder` and the IDE button)—zero extra labels or cards on the main V5 workbench.
- **API Endpoints:**
  - `PUT /api/projects/:id/services` — validates & persists service definitions for that project, syncs into `ProcessManager`, and broadcasts updated state via SSE.
  - `DELETE /api/projects/:id/services/overrides` — deletes stored override and rescans the project back to auto-detected defaults.
