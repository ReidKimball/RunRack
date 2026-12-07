# Rebrand Dev Launcher to RunRack Across App, Packaging, Docs & Tests

Branch: `feat-rebrand-to-runrack`
Linear project: [Dev Launcher](https://linear.app/reid-kimball/project/dev-launcher-aca3b8c61ee3)
Issues: [REI-846](https://linear.app/reid-kimball/issue/REI-846/rebrand-dev-launcher-to-runrack-across-app-packaging-docs-and-tests)

## Approved behavior

1. **One-Word Brand Standard (`RunRack` / `runrack`):**
   - Product & UI display name: **`RunRack`** (one word, PascalCase — matching *OrbStack*, *Raycast*, *TablePlus*, *PostHog* for clean searchability, stronger trademark distinctiveness, and space-free OS `.app` / `%APPDATA%` paths).
   - Package, CLI, storage, and bundle identifiers: **`runrack`** (`"name": "runrack"` in `package.json` & `package-lock.json`, `appId: com.reidkimball.runrack`, `productName: RunRack`, `shortcutName: RunRack` in `electron-builder.yml`).
2. **Exhaustive Repo-Wide Audit & Update:**
   - Updated all user-facing labels, window/HTML/PWA titles, service worker cache name, TopBar brand wordmark, system tray tooltips & menu items (`Open RunRack`, `Quit RunRack`), Settings **Launch at Login** copy, **Edit Services** drawer subtitle, reconnection banner, console startup/shutdown logs, diagnostics `readAppVersion()`, `AGENTS.md`, `TRADEMARK.md`, `CONTRIBUTING.md`, `.github/ISSUE_TEMPLATE/feature_request.yml`, and added `start-runrack.vbs` (keeping `start-dev-launcher.vbs` as a compatibility wrapper).
3. **Seamless Backwards Compatibility (Zero Data Loss on Upgrade):**
   - **Data directory:** Uses `.runrack-data` by default in clean directories while seamlessly falling back to existing `.dev-launcher-data` when `.runrack-data` does not yet exist; packaged Electron apps also migrate `config.json` & `overrides.json` from `%APPDATA%/Dev Launcher` (or `~/Library/Application Support/Dev Launcher`) into `RunRack` on first run without clobbering existing files. Both `.runrack-data/` and `.dev-launcher-data/` are ignored in `.gitignore`.
   - **Project manifests:** Checks `runrack.json` first while continuing to recognize `dev-launcher.json` as a legacy fallback in `discovery.ts`.
   - **Environment variables & localStorage:** Checks `RUNRACK_PORT` ahead of `DEV_LAUNCHER_PORT`; reads `runrack-theme` with fallback to `dev-launcher-theme`.
   - **Self-folder ignore list:** Keeps `'dev launcher'` and adds `'runrack'` and `'run-rack'` in `DEFAULT_IGNORED_FOLDERS`.
   - **GitHub Issues URL:** Keeps `GITHUB_REPO_URL` pointing to `https://github.com/ReidKimball/Dev-Launcher` until the GitHub repository itself is renamed on github.com (GitHub automatically redirects thereafter).

## Scope boundaries

- **In scope:** Exhaustive audit and rename across `client/`, `server/`, `electron/`, `shared/`, `package.json`, `package-lock.json` root name, `electron-builder.yml`, `.gitignore`, `.github/`, `AGENTS.md`, `TRADEMARK.md`, `CONTRIBUTING.md`, launcher VBS scripts, and unit/integration tests.
- **Out of scope:** Modifying historical completed feature archives under `zFeature_Plans/feat-*` / `zFeature_Plans/fix-*` (preserved as accurate historical records) or renaming Reid's local parent directory on disk while active shells/processes are inside it.

## Implementation

- **Packaging, Config & Governance:** `package.json`, `package-lock.json`, `electron-builder.yml`, `.gitignore`, `AGENTS.md`, `TRADEMARK.md`, `CONTRIBUTING.md`, `.github/ISSUE_TEMPLATE/feature_request.yml`, `start-runrack.vbs`, `start-dev-launcher.vbs`.
- **Frontend & PWA:** `client/index.html`, `client/public/manifest.webmanifest`, `client/public/sw.js`, `client/src/App.tsx`, `client/src/components/TopBar.tsx`, `client/src/components/SettingsModal.tsx`, `client/src/components/ServiceEditorModal.tsx`.
- **Backend & Electron:** `electron/main.ts`, `server/src/config.ts` (`getDefaultDataDir` + `migrateLegacyDataFiles`), `server/src/index.ts` (`createRunRackApp`), `server/src/diagnostics.ts`, `server/src/discovery.ts` (`runrack.json` + `dev-launcher.json` fallback), `server/src/dependencyDetector.ts`, `server/src/shellEnv.ts`, `server/src/systemActions.ts`, `shared/feedbackLinks.ts`.
- **Tests:** Updated test suite across 8 test files + added backwards-compatibility tests in `server/test/discovery.test.ts`, `server/test/diagnostics.test.ts`, and `server/test/systemActions.test.ts`.

## Verification

- `npm run typecheck` — 0 errors across `server/`, `client/`, and `electron/`.
- `npm test` — full Vitest suite including backwards-compatibility checks (`runrack.json` + `dev-launcher.json`, `.runrack-data` / `.dev-launcher-data` fallback, packaged `migrateLegacyDataFiles`, `readAppVersion()`).
- `npm run build` — production `client/dist`, `server/dist`, and `electron/dist` builds.
- Exhaustive repo `git grep` confirming zero leftover user-facing `"Dev Launcher"` strings outside intentional backwards-compatibility fallbacks, `GITHUB_REPO_URL`, and historical `zFeature_Plans/` archives.

## Results

- `npm run typecheck` — passed (0 errors across `server/`, `client/`, and `electron/`).
- `npm test` — passed (**9 test files, 48/48 tests**).
- `npm run build` — passed (`client/dist`, `server/dist`, and `electron/dist`).
- `git diff --check` — passed (0 whitespace issues).
- Limitations: Visual verification of browser/Electron window chrome, system tray labels, and future GitHub repo rename on github.com remain for Reid's session.

## Manual testing

### Open the correct version

1. From `C:\Users\Reid\Documents\Programming\dev launcher` on branch `feat-rebrand-to-runrack`, stop any running server and restart the dev stack:

```powershell
cd "C:\Users\Reid\Documents\Programming\dev launcher"
npm run dev
```

2. Open `http://localhost:5179` in your browser (and optionally run `npm run desktop` to check the Electron desktop window & system tray). Reloading preserves your existing theme, root folders, IDE selection, and service overrides via automatic backwards-compatible fallback.

### Verify RunRack Branding Across UI & Tray

3. Check the browser tab title (or Electron window title) and the top-left header wordmark next to the emerald hexagon icon: confirm both display **RunRack**.
4. Click **Settings** (top-right) and check **General → Launch at Login**: confirm the description reads `Start RunRack silently in the system tray when you sign in.`. Close **Settings**, click the pencil (**Edit services**) icon on any project header, and confirm the drawer subtitle reads `Saved locally by RunRack without modifying your project repository.`.
5. Click the **Send feedback or report a bug** (`Megaphone` icon) button → **Report a Bug** tab, click **Refresh diagnostics** if needed, and confirm **Scrubbed Local Diagnostics** reports `Starting RunRack v2.0.0` in the startup log while preserving all your detected IDEs and projects.
6. *(Optional Electron tray check via `npm run desktop`)* Right-click the system tray icon and confirm the menu items read **Open RunRack** and **Quit RunRack** with tooltip **RunRack**.

## Handoff

- **Status:** **`In Review`** (ready for Reid's PR review and manual testing)
- **Branch:** `feat-rebrand-to-runrack` (pushed to `origin`)
- **Pull Request:** [#10](https://github.com/ReidKimball/Dev-Launcher/pull/10)
- **Linear Issue:** [REI-846](https://linear.app/reid-kimball/issue/REI-846/rebrand-dev-launcher-to-runrack-across-app-packaging-docs-and-tests) — verified **`In Review`**
