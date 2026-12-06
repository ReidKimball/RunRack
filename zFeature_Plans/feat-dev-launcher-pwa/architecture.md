# Dev Launcher PWA — System Architecture

- **Linear Issue:** [REI-829](https://linear.app/reid-kimball/issue/REI-829/build-dev-launcher-local-web-dashboard-pwa-v5-workbench)
- **Linear Project:** [Dev Launcher](https://linear.app/reid-kimball/project/dev-launcher-aca3b8c61ee3)
- **Branch:** `feat-dev-launcher-pwa`
- **Visual Reference:** `mockups/v5-refined-workbench.png` (plus single destination-action Light/Dark toggle)

---

## 1. High-Level Overview

Dev Launcher is a lightweight **local Windows 11 web application + installable PWA** served by a single Node.js/TypeScript daemon on `http://localhost:4111`.

```
┌──────────────────────────────────────────────────────────────────────┐
│  Installable Desktop PWA (Edge / Chrome "Install App", React + Vite) │
│  - V5 Master-Detail Workbench (Dark Obsidian & Swiss Light themes)   │
│  - Ctrl+K Command Palette  |  Live Tabbed Logs  |  Settings Modal    │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ REST JSON + Server-Sent Events (SSE)
                                ▼
┌──────────────────────────────────────────────────────────────────────┐
│  Local Node/TS Daemon (Express on 127.0.0.1:4111)                    │
│  ├── Project Discovery & FS Watcher (C:\Users\Reid\Documents\Prog…)  │
│  ├── Windows Process Manager (spawn, port sniffer, taskkill /T /F)   │
│  ├── Telemetry Poller (uptime + process-tree RAM via PowerShell/CIM) │
│  ├── Ring-Buffered Log Hub (per-service + combined SSE stream)       │
│  └── Config Store (.dev-launcher-data/config.json)                   │
└──────────────────────────────────────────────────────────────────────┘
```

### Why a Local Web App + PWA instead of Electron?
- **Low memory overhead:** Node daemon idles at ~35–55 MB vs. 200+ MB for Electron.
- **Native desktop feel:** Edge/Chrome "Install Dev Launcher" gives a standalone frameless taskbar window with custom icon and zero browser chrome.
- **Clean Windows process ownership:** The Node daemon owns all spawned dev servers, tracks PIDs, and guarantees full process-tree cleanup via `taskkill /PID <pid> /T /F` when stopping a server, stopping a project, clicking `Stop All`, or shutting down the daemon.

---

## 2. Auto-Discovery Engine (`server/src/discovery.ts`)

Scans every configured root directory (default: `C:\Users\Reid\Documents\Programming`) up to 1 level deep per project, skipping non-project/self folders (`dev launcher`, `_backups`, `.venv`, `node_modules`, `.git`, `Tests`, etc.).

### Detection Precedence (per project folder)
1. **Explicit manifest (`dev-launcher.json`)** in the project root — highest priority for custom multi-server setups.
2. **`mprocs.yaml`** in the project root — parses `procs:` map into individual services.
3. **Root `package.json` smart splitting:**
   - Detects package manager from lockfile (`pnpm-lock.yaml` → `pnpm`, `bun.lockb`/`bun.lock` → `bun`, `yarn.lock` → `yarn`, default `npm`).
   - If `scripts` contains a `dev` script using `concurrently` AND matching sub-scripts (`dev:client`, `dev:server`, `dev:web`, `dev:api`, `dev:worker`, etc.), splits them into **separate controllable services** (e.g., `client` + `server` for `financial-copilot`) so each server gets its own card, toggle, restart button, port chip, and log tab!
   - Otherwise uses `dev` (or `start` if web framework detected).
4. **Multi-directory repo detection (`frontend/`/`web/`/`client/` + `backend/`/`server/`/`api/`):**
   - Automatically discovers separate sub-services in monorepo/split repos (e.g., `Bluesky-Dashboard` with `frontend/package.json` + `backend/app.py`).
5. **Python project detection:**
   - Detects `.venv/Scripts/python.exe` (or `.venv_*/Scripts/python.exe` or `python`) when `app.py`, `main.py`, `manage.py`, or `pyproject.toml` contains FastAPI/Uvicorn, Flask, Django, or Streamlit entrypoints.
6. **Stack Badge Derivation:** Inspects dependencies/files to compute concise high-signal badges (`Next · FastAPI`, `Vite · Express`, `Next.js`, `Vite · React`, `Python`, etc.).
7. **Live FS Watching:** Uses `fs.watch` on root folders (debounced 750ms) so newly created folders appear automatically without needing a manual refresh button in the header. Manual rescan remains available in **Settings**.

---

## 3. Windows Process Management & Telemetry (`server/src/processManager.ts`)

- **Spawning:** Spawns commands via `cmd.exe /d /s /c <command>` with `cwd = service.cwd`, `windowsHide: true`, and `FORCE_COLOR=0` (or ANSI stripping) so logs stay crisp and readable.
- **Port Sniffing:** Parses stdout/stderr lines in real time for local URLs/ports (`http://localhost:3000`, `http://127.0.0.1:8000`, `Local: http://localhost:5173`, `listening on port 4000`, etc.) and updates `detectedPort` / `detectedUrl` live.
- **Process-Tree Termination:** On Windows, calling `child.kill()` only kills `cmd.exe`, leaving `node.exe`/`vite`/`uvicorn` orphaned on the port. Every stop/restart executes `taskkill /PID <pid> /T /F` (awaited with timeout + fallback) and verifies process exit before marking the service stopped.
- **Memory & Uptime Telemetry:** Every 5 seconds while at least one service is running, queries total working-set RAM (MB) for active root PIDs + descendants via a single lightweight PowerShell CIM query (`Win32_Process`), updating cards smoothly over SSE.
- **Log Ring Buffer:** Retains the last 500 structured `LogEntry` lines per service (timestamp, level/status classification, stream, stripped clean text) and broadcasts new lines via SSE (`GET /api/events`).

---

## 4. Shared API & SSE Contract (`shared/types.ts`)

### REST Endpoints
| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/projects` | List all discovered projects with live service statuses, ports, uptime, RAM |
| `POST` | `/api/rescan` | Force immediate re-scan of configured root folders |
| `POST` | `/api/projects/:id/start` | Start all services of a project |
| `POST` | `/api/projects/:id/stop` | Stop all running services of a project |
| `POST` | `/api/projects/:id/restart` | Restart all services of a project |
| `POST` | `/api/projects/:id/services/:serviceId/start` | Start one service |
| `POST` | `/api/projects/:id/services/:serviceId/stop` | Stop one service |
| `POST` | `/api/projects/:id/services/:serviceId/restart` | Restart one service |
| `POST` | `/api/stop-all` | Stop every running service across all projects |
| `GET` | `/api/projects/:id/logs?serviceId=...` | Fetch buffered logs for a project or single service |
| `DELETE` | `/api/projects/:id/logs?serviceId=...` | Clear buffered logs |
| `POST` | `/api/projects/:id/open-folder` | Open project folder in Windows Explorer |
| `POST` | `/api/projects/:id/open-vscode` | Open project folder in VS Code |
| `GET` | `/api/settings` | Read persisted root folders, ignored folders, and theme/startup prefs |
| `PUT` | `/api/settings` | Update root folders or project settings and trigger rescan |
| `GET` | `/api/events` | Server-Sent Events stream (`snapshot`, `project-update`, `log`, `logs-cleared`) |

---

## 5. UI & Theme Architecture (`client/`)

Implements **Version 5** (`mockups/v5-refined-workbench.png`) faithfully with Reid's final theme-toggle refinement:
- **Top Bar:**
  - Left: Geometric dark-emerald logo + `Dev Launcher`.
  - Center: `Search or launch...  Ctrl K` button opening the instant fuzzy Command Palette (also filters sidebar).
  - Right: **Single Light/Dark toggle button** following destination-action best practice (Sun icon `☀` in Dark Mode with tooltip `"Switch to light mode"`; Moon icon `☾` in Light Mode with tooltip `"Switch to dark mode"`) + **Settings** button.
- **Left Sidebar:**
  - `RUNNING · N` section header (the **only** place displaying running count) with right-aligned global **`Stop All`** button (the **only** `"Stop All"` button on screen).
  - Running project rows: green status dot, project name, right-aligned `running/total` badge (`2/2`, `1/1`), selected row highlighted with cyan left bar.
  - `PROJECTS` section: **no port chips** — clean muted dot, project name, and one-click Play `[▶]` button.
- **Right Main Stage:**
  - Selected project title, concise stack badge (`Next · FastAPI`), quiet monospace path (`~/Programming/...`), cleanly separated **`Restart`** and **`Stop`** buttons (or **`Start`** when stopped), **`Open Folder`**, and **`VS Code`**.
  - Responsive horizontal grid of **Server Cards**: emerald top hairline when running, service name + framework subtitle, tactile emerald ON/OFF switch, distinct single clockwise restart arrow (`↻`), clickable `localhost:PORT ↗` chip, and `uptime · RAM` telemetry.
  - Docked collapsible tabbed **Live Console**: `All` + per-service tabs, `Clear`, `Copy`, collapse chevron (`^`), color-coded INFO/200/4xx/5xx/ERR lines, auto-scroll when pinned to bottom.
- **PWA Manifest & Service Worker:**
  - `client/public/manifest.webmanifest` (`display: "standalone"`, `start_url: "/"`, custom icons) + `client/public/sw.js` for clean Edge/Chrome desktop installation.
