# Add Native Open Terminal Button & Cross-Ecosystem 1-Click Install & Retry

Branch: `feat-terminal-and-dep-install`
Linear project: [Dev Launcher](https://linear.app/reid-kimball/project/dev-launcher-aca3b8c61ee3)
Issues: [REI-843](https://linear.app/reid-kimball/issue/REI-843/add-native-open-terminal-button-and-cross-ecosystem-1-click-install)

## Approved behavior

1. **Native-to-OS Open Terminal button:**
   - Sits cleanly between **Open Folder** and **Open IDE** in the project header.
   - **Windows:** Launches Windows Terminal (`wt.exe -d "<path>"`) if installed, falling back to PowerShell (`powershell.exe -NoExit -Command "Set-Location -LiteralPath '<path>'"`).
   - **macOS:** Launches native **Terminal.app** opened straight to the project folder via `open -a Terminal "<path>"`.
   - **Linux:** Launches the first available desktop terminal (`x-terminal-emulator`, `gnome-terminal`, `konsole`, `xfce4-terminal`, `kitty`, `alacritty`, `wezterm`, `xterm`) in `cwd: targetPath`.
2. **Cross-Ecosystem Missing-Dependency Detection (`server/src/dependencyDetector.ts`):**
   - Inspects failed service output + project files across `service.cwd` and `projectRoot` on Windows, macOS, and Linux:
     - **Node / JS / TS (`package.json`):** Picks exact package manager from lockfiles (`pnpm-lock.yaml` → `pnpm install`, `bun.lock`/`bun.lockb` → `bun install`, `yarn.lock` → `yarn install`, fallback → `npm install`). Catches missing `node_modules/`, missing local binaries (`vite`, `next`, `tsx`, etc.), `Cannot find module` / `ERR_MODULE_NOT_FOUND`, and cross-OS native binding mismatches (e.g., Windows↔Mac copied `node_modules`). Does **not** misclassify missing global runtimes (`npm`, `node`, `pnpm`, `yarn`, `bun`) as a project dependency install.
     - **Python (`uv.lock`, `poetry.lock`, `Pipfile`, `requirements.txt`, `pyproject.toml`):** Catches `ModuleNotFoundError`, `ImportError`, and missing Python tools (`uvicorn`, `fastapi`, `flask`, `streamlit`, `django`, `pytest`). Picks `uv sync`, `poetry install`, `pipenv install`, or `.venv` creation + pip install (platform-aware `.venv\Scripts\pip.exe` on Windows vs `.venv/bin/pip` on macOS/Linux).
     - **Ruby (`Gemfile`), PHP (`composer.json`), Go (`go.mod`):** Detects missing gems/vendor/modules and suggests `bundle install`, `composer install`, or `go mod tidy && go mod download`.
3. **1-Click `Install & Retry` (progressive disclosure):**
   - When a service exits due to missing project dependencies, displays a calm amber inline banner on the server card (matching Rogue Port Killer) with the human-readable reason and an **`Install & Retry`** button (tooltip shows the exact install command).
   - Clicking **`Install & Retry`** runs the detected install command in `installCwd`, streams live install logs straight into the existing Console panel, shows `Installing dependencies…` status on the card, supports Stop/Quit tree cancellation, re-resolves Python `.venv` executable if `.venv` was just created, and automatically restarts the dev server upon exit `0`.

## Scope boundaries

- **In scope:** Native OS Open Terminal button, cross-ecosystem missing-dependency detection, 1-click Install & Retry execution + live log streaming + automatic retry, and cross-platform unit + integration tests.
- **Out of scope:** Embedded `xterm.js` + `node-pty` interactive terminal tab (deferred to avoid native C++ build friction across OS/arch), custom preferred terminal selector in Settings (can follow later if desired).

## Implementation

- `shared/types.ts`: Added `MissingDependencyInfo`, plus `missingDependency` and `installingDependencies` on `ServiceState`.
- `server/src/dependencyDetector.ts`: New cross-ecosystem pure missing-dependency detector with full `win32`/`darwin`/`linux` support.
- `server/src/systemActions.ts`: Added pure exported `resolveTerminalLaunch()` + `openTerminal()` across Windows, macOS, and Linux.
- `server/src/processManager.ts`: Integrated `detectMissingDependency()` on service failure and added `installDependenciesAndRetry()` with live log streaming, tree-kill support, Python `.venv` command refresh, and automatic restart on success.
- `server/src/routes.ts`: Added `POST /api/projects/:id/open-terminal` and `POST /api/projects/:id/services/:serviceId/install-and-retry`.
- `client/src/api.ts`, `client/src/App.tsx`, `client/src/components/ProjectStage.tsx`, `client/src/components/ServerCard.tsx`: Added **Terminal** button between **Open Folder** and **IDE**, plus progressive-disclosure missing-dependency amber banner with **`Install & Retry`** and `Installing dependencies…` state.
- `server/test/dependencyDetector.test.ts`, `server/test/systemActions.test.ts`, `server/test/processManager.test.ts`: Cross-platform unit tests and end-to-end `installDependenciesAndRetry` integration test.

## Verification

- `npm run typecheck` — 0 errors across `server/`, `client/`, and `electron/`.
- `npm test` — full Vitest suite including `dependencyDetector.test.ts`, terminal launch tests, and `installDependenciesAndRetry` integration test.
- `npm run build` — production client, server, and Electron builds.

## Results

- `npm run typecheck` — passed (0 errors across `server/`, `client/`, and `electron/`).
- `npm test` — 8 test files, **38/38 tests passed** (including `dependencyDetector.test.ts` covering Node/pnpm/yarn/bun, Vite multi-line unresolved imports, cross-OS native binary mismatch, Python uv/poetry/pip + `.venv`, Ruby/PHP/Go, Windows/macOS/Linux `resolveTerminalLaunch`, end-to-end `ProcessManager.installDependenciesAndRetry`, and `shellEnv.test.ts` verifying `buildCleanChildEnv` strips Dev Launcher's `node_modules/.bin` and `npm_*` vars).
- `npm run build` — passed (`client/dist`, `server/dist`, `electron/dist`).
- Limitations: Native GUI launch of Windows Terminal / macOS Terminal.app and live browser click-through of the amber `Install & Retry` banner require manual verification in Reid's desktop session.

## Manual testing

### Verify Open Terminal button (Windows & macOS)

1. Select any project in Dev Launcher and confirm the **Terminal** button sits cleanly between **Open Folder** and your **IDE** button.
2. Click **Terminal**.
   - **On Windows:** Confirm Windows Terminal (or PowerShell) opens directly in that project's folder.
   - **On macOS:** Confirm Terminal.app opens directly in that project's folder.

### Verify 1-Click Install & Retry

3. Pick a Node/Vite project (or temporarily rename its `node_modules` folder to `node_modules.bak`) and click **Start**.
4. Confirm the server exits with a calm amber banner on the card showing the missing dependency reason (e.g., `Missing dependencies ("vite" not found)`) and an **`Install & Retry`** button (hover to see the exact `npm install` / `pnpm install` command).
5. Click **`Install & Retry`**. Confirm the card shows **`Installing dependencies…`**, install progress streams live into the Console panel, and once installation finishes, the dev server automatically starts and displays its clickable `localhost:PORT ↗` link.
6. *(Optional Python test)* On a Python project missing `.venv` or a package from `requirements.txt` / `uv.lock`, click **Start** → verify the amber banner suggests the right Python install command → click **`Install & Retry`** and verify it installs and auto-starts.

## Handoff

- **Status:** **`Done`**
- **Pull Request:** [#6](https://github.com/ReidKimball/Dev-Launcher/pull/6) (merged to `main` at `aeff252`; branch `feat-terminal-and-dep-install` deleted)
- **Linear Issue:** [REI-843](https://linear.app/reid-kimball/issue/REI-843/add-native-open-terminal-button-and-cross-ecosystem-1-click-install) — verified **`Done`**
