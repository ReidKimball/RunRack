# Pre-Flight Port Conflict Detection, Amber Port-Drift Recovery & Port Conflict Settings

Branch: `feat-port-conflict-and-drift`
Linear project: [RunRack](https://linear.app/reid-kimball/project/runrack-aca3b8c61ee3)
Issues: [REI-855](https://linear.app/reid-kimball/issue/REI-855/add-pre-flight-port-conflict-detection-amber-port-drift-recovery-and)

## Approved behavior

1. **Learned Clean Ports & Target Port Precedence (Zero Repo Pollution):**
   - Stores observed clean listening ports in `<dataDir>/learned-ports.json` (`.runrack-data/learned-ports.json` in dev; `userData/learned-ports.json` in packaged Electron) without modifying user repositories.
   - Resolves each service's target port with precedence: **explicit** (`overrides.json` / `runrack.json` / `mprocs.yaml` / CLI `--port` flag) → **learned clean port** (`learned-ports.json`) → **framework default guess** (`discovery.ts` e.g. `5173`, `3000`, `8000`).
2. **Pre-Flight Port Conflict Detection & Lightweight Prompt:**
   - Runs before starting a whole project (Sidebar Play button, Project Stage **Start**, Command Palette `Ctrl+K`/`⌘K`) and before toggling an individual service card **ON**.
   - Checks RunRack-managed running services in-memory and probes external OS listeners via cross-platform `node:net` TCP connect (invoking `scanListeningPorts()` only when a target port is actually occupied).
   - When conflicts exist and `Port Conflicts` setting is **`Ask me`** (default), displays a lightweight conflict modal listing each colliding port and holder with three options:
     - **`Stop <Project> & Start`** (stops the entire conflicting project—or stops conflicting projects / kills external holder—then starts the target cleanly on its native ports)
     - **`Keep <Project> & Start`** (starts the target anyway)
     - **`Cancel`** (`Esc` / backdrop click also cancels)
3. **Always-Truthful Amber Port-Drift Warning on Running Cards:**
   - Detects silent port drift when a service emits a framework port-shift log line (e.g., Vite `Port 5173 is in use, trying another one...`, Next.js `Port 3000 is in use, trying 3001 instead`) OR binds `detectedPort !== expectedPort` while another process occupies `expectedPort`.
   - Avoids false positives on custom-port configs (e.g. `vite.config.ts` hardcoding `5179` when `:5173` is free) by keeping them green and saving the observed port to `learned-ports.json`.
   - When `portDrift` is active, renders the server card with an **amber top border**, **amber status dot**, **amber sidebar indicator dot** in `RUNNING · N`, and an inline amber warning banner:
     - `Port shifted :5173 → :5174 (:5173 used by AI-SCD-Guide)` with 1-click **`Reclaim :5173`** (stops the conflicting project and restarts this service on `:5173`), **`Kill & Reclaim :5173`** (external PID), or **`Restart on :5173`** (if the holder has since stopped and `:5173` is now free).
   - Remains visible whenever port drift is true (no dismiss/hide state); clears automatically on stop or clean restart.
4. **Settings → General → `Port Conflicts`:**
   - Persists `portConflictPolicy` (`'ask' | 'auto-stop' | 'allow-shift'`) in `config.json` (backwards-compatible default `'ask'`).
   - **`Ask me`** *(default)* — Prompt before starting a project or service that shares a port.
   - **`Auto-stop conflicting`** — Automatically stops conflicting RunRack-managed projects before starting (with a calm status toast), while still showing the prompt before terminating unmanaged external OS processes.
   - **`Allow port shift`** — Skips the pre-flight prompt and starts immediately (drifted running cards still display the amber warning banner).

## Scope boundaries

- **In scope:** Shared contract updates, `learned-ports.json` store, cross-platform pre-flight conflict checker, `ProcessManager` port-drift detection + `reclaim-port` + live holder refresh when other projects stop, REST API endpoints, `PortConflictModal`, amber drifted `ServerCard` + `Sidebar` indicator, `SettingsModal` `Port Conflicts` setting, and cross-platform unit + integration tests.
- **Out of scope:** Local `.localhost` reverse proxy, per-service custom environment variable editor, or modifying user project repositories (CORS/Vite configs).
- **Compatibility:** Fully backwards-compatible with existing `config.json` and `overrides.json` files across Windows, macOS, and Linux (both dev and packaged Electron).

## Implementation

- **Shared Contract (`shared/types.ts`):**
  - Add `PortConflictPolicy`, `ExpectedPortSource`, `PreflightPortConflict`, `PreflightCheckResult`, `PortDrift`, `StartConflictAction`, `StartWithConflictsResponse`.
  - Add `expectedPortSource?: ExpectedPortSource` to `ServiceDefinition`, `portDrift?: PortDrift` to `ServiceState`, and `portConflictPolicy?: PortConflictPolicy` to `LauncherSettings`.
- **Persistence & Discovery (`server/src/config.ts`, `server/src/learnedPorts.ts`, `server/src/discovery.ts`, `server/src/overrides.ts`):**
  - Normalize/persist `portConflictPolicy` in `config.ts` (default `'ask'`).
  - Add `server/src/learnedPorts.ts` for loading/saving `<dataDir>/learned-ports.json`.
  - Mark `expectedPortSource` (`'explicit'` vs `'inferred'`) in `discovery.ts` and `overrides.ts`.
- **Cross-Platform Port Probing & Drift Parsing (`server/src/portScanner.ts`):**
  - Export pure `extractPortDriftFromLine(line)` supporting Vite, Next.js, Nuxt, Astro, and generic `port <N> is in use` messages.
  - Export cross-platform `isPortOccupiedTcp(port)` using `node:net` (`127.0.0.1` + `::1`) so pre-flight checks are fast when ports are free.
  - Enhance `findProcessOnPort(port, managedRootPids)` to accept managed process info.
- **Process Manager & API (`server/src/processManager.ts`, `server/src/routes.ts`, `server/src/index.ts`):**
  - Integrate `learned-ports.json` on project sync and clean port bind.
  - Add `preflightCheck(projectId, serviceId?)`, conflict-aware `startProject` / `startService`, `reclaimServicePort(projectId, serviceId)`, and automatic holder refresh on drifted services when another project stops.
  - Expose `POST /api/projects/:id/preflight`, conflict-aware `POST /api/projects/:id/start` & `POST /api/projects/:id/services/:serviceId/start`, and `POST /api/projects/:id/services/:serviceId/reclaim-port`.
  - Update `PUT /api/settings` to persist `portConflictPolicy`.
- **Frontend UI (`client/src/`):**
  - `api.ts`: Add `preflightStart`, `reclaimServicePort`, and optional `{ conflictAction }` on `startProject` / `startService`.
  - `components/PortConflictModal.tsx`: Lightweight conflict prompt with `Stop <Project> & Start`, `Keep <Project> & Start`, and `Cancel`.
  - `components/ServerCard.tsx`: Amber top border, amber status dot, and inline amber drift banner with `Reclaim :<port>` / `Kill & Reclaim :<port>` / `Restart on :<port>`.
  - `components/Sidebar.tsx`: Amber status dot on running projects that have an active drifted service.
  - `components/SettingsModal.tsx`: `Port Conflicts` 3-way selector under **General** tab.
  - `App.tsx` & `ProjectStage.tsx`: Wire pre-flight flow for whole-project Start (Sidebar, ProjectStage, CommandPalette) and single-service ON toggle, auto-stop toast feedback, and `Reclaim :<port>` action.

## Verification

- `npm run typecheck` — TypeScript strict check across `server/`, `client/`, and `electron/`.
- `npm test` — Vitest suite including new tests for:
  - Pure port-drift log parsing (`extractPortDriftFromLine`), target port precedence (`explicit` > `learned` > `inferred`), and `learned-ports.json` persistence.
  - End-to-end pre-flight detection (managed + external TCP listener), `auto-stop` stopping managed projects while preserving prompt for external PIDs, silent port-drift detection (with zero false positives on custom-port services when default port is free), live holder refresh when conflicting project stops, and `reclaimServicePort`.
  - Settings persistence & backwards compatibility for `portConflictPolicy`.
- `npm run build` — Production Vite client, server, and Electron builds.

## Results

- `npm run typecheck` — passed (0 errors across `server/`, `client/`, and `electron/`).
- `npm test` — passed (**10 test files, 56/56 tests**, including 8 new tests in `server/test/portConflictAndDrift.test.ts` covering Vite/Next.js/generic port-drift log parsing, `learned-ports.json` precedence & persistence, `portConflictPolicy` config persistence & legacy fallback, loopback TCP probing, end-to-end pre-flight managed & external conflict detection, silent port drift, zero false positives on custom-port configs, live holder refresh when conflicting project stops, and whole-project `reclaimServicePort`).
- `npm run build` — passed (`client/dist`, `server/dist`, and `electron/dist`).
- `git diff --check` — passed (0 whitespace issues).
- **Limitations:** Interactive browser/Electron click-through of `PortConflictModal`, amber card/sidebar visuals across Dark and Light themes, and live testing against `AI-SCD-Guide` + `financial-copilot` remain for Reid's desktop session.

## Manual testing

### Open the correct version

1. Stop any running RunRack server or Electron desktop app so backend and frontend changes load cleanly, then start the dev stack from this branch:

```powershell
cd "C:\Users\Reid\Documents\Programming\dev launcher"
npm run dev
```

2. Open `http://localhost:5179` in your browser (or run `npm run desktop` to verify inside the Electron window). Reloading preserves saved settings in `.runrack-data/config.json` and learned clean ports in `.runrack-data/learned-ports.json`.

### Verify Pre-Flight Conflict Prompt (`Ask me` default) & Amber Port-Drift Warning

3. Under **PROJECTS** in the left sidebar, click the Play button beside **AI-SCD-Guide** (or select **AI-SCD-Guide** and click **Start**). Wait until its **client (Vite)** card shows **`localhost:5173 ↗`** with a green top border.
4. Select **financial-copilot** in the sidebar and click **Start** (or click the Play button next to **financial-copilot**). Confirm a modal opens titled **Port conflict starting financial-copilot** listing `client expects :5173` — `used by AI-SCD-Guide (client)`.
5. Click **Cancel** (or press `Esc`). Confirm the modal closes and **financial-copilot** stays stopped.
6. Click **Start** on **financial-copilot** again, then click **Keep AI-SCD-Guide & Start**.
7. Confirm **AI-SCD-Guide** stays green on `:5173`, while **financial-copilot**’s **client (Vite)** card shifts to **`localhost:5174 ↗`** with:
   - An **amber top border** and **amber status dot** on the card
   - An **amber status dot** beside **financial-copilot** under **RUNNING · 2** in the sidebar
   - An inline amber warning banner reading `Port shifted :5173 → :5174 (:5173 used by AI-SCD-Guide)` with a **Reclaim :5173** button.

### Verify 1-Click `Reclaim :5173` (Stops Whole Conflicting Project)

8. On **financial-copilot**’s **client (Vite)** card, click **Reclaim :5173**.
9. Confirm:
   - The **entire AI-SCD-Guide project** stops (all of its services stop and **AI-SCD-Guide** moves out of **RUNNING**).
   - **financial-copilot**’s **client (Vite)** restarts cleanly on **`localhost:5173 ↗`**, its card top border and sidebar dot turn **green**, and the amber warning banner disappears.
   - Opening **`localhost:5173 ↗`** loads Financial Copilot with no `Untrusted origin.` error.

### Verify Single-Service Toggle Pre-Flight & `Stop <Project> & Start`

10. With **financial-copilot** still running on `:5173`, select **AI-SCD-Guide** in the sidebar and toggle the ON/OFF switch on its **client (Vite)** card.
11. Confirm the **Port conflict starting AI-SCD-Guide · client** prompt appears showing `:5173` used by **financial-copilot**.
12. Click **Stop financial-copilot & Start**. Confirm **financial-copilot** stops completely and **AI-SCD-Guide · client** starts cleanly on **`localhost:5173 ↗`** (green).

### Verify Settings → `Port Conflicts` Policy (`Auto-stop conflicting` & `Allow port shift`)

13. Click **Settings** in the top-right bar and stay on the **General** tab.
14. Under **PORT CONFLICTS**, confirm the three options appear: **Ask me**, **Auto-stop conflicting**, and **Allow port shift**.
15. Select **Auto-stop conflicting**, click **Save Changes**, and close Settings (`Esc`).
16. With **AI-SCD-Guide** still running on `:5173`, click **Start** on **financial-copilot**. Confirm no modal appears, **AI-SCD-Guide** stops automatically (toast reports `Stopped AI-SCD-Guide to free colliding port`), and **financial-copilot** starts cleanly on **`localhost:5173 ↗`**.
17. Reopen **Settings → General**, select **Allow port shift**, click **Save Changes**, close Settings, and start **AI-SCD-Guide** while **financial-copilot** is running. Confirm no modal appears and **AI-SCD-Guide · client** shifts to `:5174` with the amber drift warning banner.
18. Reopen **Settings → General**, switch **PORT CONFLICTS** back to your preferred default (e.g., **Ask me** or **Auto-stop conflicting**), click **Save Changes**, and reload the page (`Ctrl+R`) to confirm persistence.

## Handoff

- **Status:** **`Done`**
- **Pull Request:** [#11](https://github.com/ReidKimball/RunRack/pull/11) (`MERGED` to `main` at `36bf5eaafc8a3d2aed2703b5d62e1967cefd757c` / `36bf5ea`; remote & local branch `feat-port-conflict-and-drift` deleted)
- **Linear Issue:** [REI-855](https://linear.app/reid-kimball/issue/REI-855/add-pre-flight-port-conflict-detection-amber-port-drift-recovery-and) — verified **`Done`**
