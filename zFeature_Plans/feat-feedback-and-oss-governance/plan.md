# Add MIT + Trademark Governance, TopBar Feedback & Bug Report Modal, Rotating `app.log` & Scrubbed `Copy Diagnostics`

Branch: `feat-feedback-and-oss-governance`
Linear project: [Dev Launcher](https://linear.app/reid-kimball/project/dev-launcher-aca3b8c61ee3)
Issues:
- [REI-844](https://linear.app/reid-kimball/issue/REI-844/add-mit-trademarkmd-licensing-issues-only-contributing-policy-and) — MIT + `TRADEMARK.md` licensing, Issues-Only `CONTRIBUTING.md` policy & GitHub Issue Forms
- [REI-845](https://linear.app/reid-kimball/issue/REI-845/add-topbar-feedback-and-bug-report-modal-rotating-local-applog-and) — TopBar Feedback & Bug Report modal, rotating local `app.log` & scrubbed `Copy Diagnostics`

## Approved behavior

1. **Open-Source Licensing, Trademark Protection & 100% Issues-Only Governance (`REI-844`):**
   - **`LICENSE` (MIT) + `package.json` (`"license": "MIT"`):** Standard plain-ASCII MIT License (`Copyright (c) 2026 Reid Kimball`) so source code is auditable on GitHub, corporate-laptop friendly, and cleanly rendered by Windows NSIS installers.
   - **`TRADEMARK.md`:** T3 Code / Yaak-style trademark reservation explicitly clarifying that MIT does **not** grant rights to the project name, logos, icons (`build/`), wordmarks, or official domains; forks must remove official branding and state clearly that they are unofficial. *(Structured for an easy 1-word update once Reid picks the final brand name.)*
   - **`CONTRIBUTING.md` + `.github/PULL_REQUEST_TEMPLATE.md`:** Welcomes bug reports and workflow-friction ideas in GitHub Issues while politely enforcing a **100% Issues-Only (no external PRs yet)** policy during early alpha to keep UI taste cohesive and preserve sole copyright ownership.
   - **Structured GitHub Issue Forms (`.github/ISSUE_TEMPLATE/`):**
     - `bug_report.yml` (`what-happened`, `steps`, `os`, `version`, `diagnostics`)
     - `feature_request.yml` (`friction`, `ideal-flow`, `os`, `version`) framed around workflow friction rather than UI prescriptions
     - `config.yml` (`blank_issues_enabled: true` so direct web visitors see the structured YAML templates while in-app links can pre-fill GitHub's **Add a description** box directly via `body=...`)

2. **TopBar Megaphone Button, Tabbed `Feedback & Bug Report` Modal & `Ctrl+K` Integration (`REI-845`):**
   - **TopBar Entry Point:** A square `Megaphone` icon button (`title="Send feedback or report a bug"`) sits immediately to the left of the light/dark theme toggle button in `TopBar.tsx`.
   - **Command Palette (`Ctrl+K` / `⌘K`):** Typing `feedback`, `bug`, `issue`, `idea`, `feature`, or `diagnostics` surfaces progressive-disclosure quick actions opening the modal directly on either **Share Feedback** or **Report a Bug**.
   - **Tabbed `Feedback & Bug Report` Modal (`FeedbackModal.tsx`):**
     - **Tab 1 — `Share Feedback`:** Category pills (**Feature Idea**, **Workflow Friction**, **General Feedback**), optional workflow-friction & ideal-flow inputs (never blocking immediate 1-click launch), built-in Tally Quick Form URL support (`TALLY_FEEDBACK_URL` in `shared/feedbackLinks.ts` passing `?v=&os=&arch=&category=&feedback=&wish=`), and **Open Feature Request on GitHub ↗** populating GitHub's **Add a title** (up to 140 chars on a whole-word boundary) and **Add a description** (`body=...`) with the full untruncated text, 10x wish, OS, and app version.
     - **Tab 2 — `Report a Bug`:** Optional short summary & what-happened/steps inputs, live scrollable preview of **Scrubbed Local Diagnostics**, 1-click **Copy Diagnostics** button (`Copied!` state), **Include diagnostics in GitHub bug report** checkbox, and **Open Bug Report on GitHub ↗** populating GitHub's **Add a title** and **Add a description** (`body=...`) with the full bug description and scrubbed diagnostics (with smart URL-length guard that auto-copies full diagnostics to clipboard if truncated).

3. **Privacy-Safe Rotating Local Error Log (`app.log`) & Diagnostics API (`REI-845`):**
   - Writes internal startup, discovery, port-conflict, missing-command, and service/route errors to `<dataDir>/app.log` (`.dev-launcher-data/app.log` in dev/CLI; `app.getPath('userData')/app.log` in packaged Electron), rotating to `app.log.1` when size reaches 1 MB (`1_048_576` bytes).
   - Cross-platform scrubber (`scrubSensitiveText`) replaces user home directories (`C:\Users\<name>`, `/Users/<name>`, `/home/<name>`) with `~` and redacts secret tokens/keys (`KEY=`, `TOKEN=`, `SECRET=`, `PASSWORD=`, `Bearer ...`, `sk-...`, `ghp_...`, `github_pat_...`, URL credentials) across Windows, macOS, and Linux. Never reads or logs `.env` files, and never phones home.
   - `GET /api/diagnostics` returns `{ report, markdown }` summarizing app version, OS/arch/release, Node version, runtime mode (`electron-packaged` | `electron-dev` | `node-server`), configured & detected IDE labels, root folder/project/running counts, and scrubbed recent `app.log` lines.

## Scope boundaries

- **In scope:** MIT + `TRADEMARK.md` + `CONTRIBUTING.md` (100% Issues-Only) + `.github` templates, TopBar `Megaphone` button, 2-tab `FeedbackModal` (`Share Feedback` + `Report a Bug`), `Ctrl+K` quick actions, Tally + GitHub prefilled URL builders, rotating 1 MB `app.log`, cross-platform privacy scrubber, `GET /api/diagnostics`, and unit + route integration tests.
- **Out of scope / Deferred:**
  - Final product/brand rename (tabled by Reid for a dedicated branding pass).
  - Creating the live external Tally.so account/form ID (`TALLY_FEEDBACK_URL` is wired and tested in `shared/feedbackLinks.ts` so pasting the URL activates the 1-click Tally button with zero UI changes).
  - Making the GitHub repository public and publishing downloadable `.exe`/`.dmg` releases (tracked separately under `REI-834`).
  - Cloud telemetry or background error reporting (explicitly excluded by design).

## Implementation

- **Shared (`shared/types.ts`, `shared/feedbackLinks.ts`):**
  - Shared `RuntimeMode`, `FeedbackCategory`, `DiagnosticsReport`, and `DiagnosticsResponse` types.
  - Pure URL builders `buildTallyFeedbackUrl`, `buildGitHubFeatureUrl`, `buildGitHubBugUrl`, and `platformToGitHubOsOption` aligned 1-to-1 with `.github/ISSUE_TEMPLATE/*.yml` field IDs.
- **OSS Governance (`LICENSE`, `TRADEMARK.md`, `CONTRIBUTING.md`, `.github/ISSUE_TEMPLATE/*`, `.github/PULL_REQUEST_TEMPLATE.md`, `package.json`):**
  - Plain-ASCII MIT license, trademark notice, Issues-Only contributor guide, PR notice, and structured YAML issue forms.
- **Backend & Electron (`server/src/diagnostics.ts`, `server/src/index.ts`, `server/src/processManager.ts`, `server/src/discovery.ts`, `server/src/routes.ts`, `electron/main.ts`, `server/test/diagnostics.test.ts`):**
  - `scrubSensitiveText`, `AppLogger` (1 MB rotation), `buildDiagnosticsReport`, `formatDiagnosticsMarkdown`, `GET /api/diagnostics`, `runtimeMode` wiring from Electron, internal error hooks, and cross-platform unit + API tests.
- **Frontend (`client/src/api.ts`, `client/src/components/TopBar.tsx`, `client/src/components/FeedbackModal.tsx`, `client/src/components/CommandPalette.tsx`, `client/src/App.tsx`):**
  - TopBar `Megaphone` button left of theme toggle, 2-tab `FeedbackModal` (`Share Feedback` & `Report a Bug`), `Copy Diagnostics`, and `Ctrl+K` shortcuts.

## Verification

- `npm run typecheck` — 0 TypeScript errors across `server/`, `client/`, and `electron/`.
- `npm test` — full Vitest suite including new `server/test/diagnostics.test.ts` covering Windows/macOS/Linux path & secret scrubbing, 1 MB log rotation, `GET /api/diagnostics`, URL builders, URL truncation, and YAML template field ID alignment.
- `npm run build` — production `client/dist`, `server/dist`, and `electron/dist` builds.

## Results

- `npm run typecheck` — passed (0 errors across `server/`, `client/`, and `electron/`).
- `npm test` — passed (**9 test files, 46/46 tests**, including `server/test/diagnostics.test.ts` covering Windows/macOS/Linux path & secret scrubbing, `app.log` → `app.log.1` rotation, `GET /api/diagnostics`, Tally & GitHub URL builders, URL length truncation, and 1-to-1 field ID alignment with `.github/ISSUE_TEMPLATE/*.yml`).
- `npm run build` — passed (`client/dist`, `server/dist`, and `electron/dist`).
- `git diff --check` — passed (0 whitespace issues; `LICENSE` verified pure 7-bit ASCII for Windows NSIS compatibility).
- Limitations: Interactive browser/Electron click-through of the TopBar `Megaphone` button, clipboard copy via **Copy Diagnostics**, and opening the pre-filled GitHub Issue URLs in the OS browser require manual verification in Reid's session (and `TALLY_FEEDBACK_URL` in `shared/feedbackLinks.ts` remains empty until Reid creates a Tally form).

## Manual testing

### Open the correct version

1. From `C:\Users\Reid\Documents\Programming\dev launcher` on branch `feat-feedback-and-oss-governance`, stop any running Dev Launcher server and start the dev stack:

```powershell
cd "C:\Users\Reid\Documents\Programming\dev launcher"
npm run dev
```

2. Open `http://localhost:5179` in your browser (or run `npm run desktop` for the Electron desktop window). Reloading the page clears unsent text inside the Feedback modal while preserving `.dev-launcher-data/app.log` on disk.

### Check TopBar Megaphone Button & Share Feedback Tab

3. In the top-right header bar, immediately to the left of the Sun/Moon theme button, click the **Send feedback or report a bug** (`Megaphone` icon) button. Confirm the **Feedback & Bug Report** modal opens on the **Share Feedback** tab.
4. Select **Workflow Friction**, type `Hard to tell which project owns port 3000` in **What workflow friction are you hitting, or what's on your mind?**, and type `Group running ports at top` in **What would make this 10x better? (Optional)**.
5. Click **Open Feature Request on GitHub ↗** and confirm GitHub's **Create new issue** page opens with a clean non-truncated **Add a title** AND the full untruncated workflow friction text, 10x wish, OS (`Windows`), and App Version (`2.0.0`) populated directly inside the **Add a description** box.

### Check Report a Bug Tab, Scrubbed Diagnostics & Copy Diagnostics

6. Return to Dev Launcher and click the **Report a Bug** tab inside the **Feedback & Bug Report** modal.
7. Inspect the **Scrubbed Local Diagnostics** preview box and confirm:
   - App version (`2.0.0`), OS/arch (`win32` / `x64`), runtime mode, detected IDEs, project count, and recent `app.log` entries appear.
   - No raw `C:\Users\Reid` path or `.env` secret appears anywhere (user home paths are replaced with `~`).
8. Click **Copy Diagnostics**. Confirm the button switches to **Copied!** and pasting into any text editor shows the clean Markdown diagnostics block.
9. In **Short summary**, enter `Test bug prefill`, leave **Include diagnostics in GitHub bug report** checked, and click **Open Bug Report on GitHub ↗**. Confirm GitHub's **Create new issue** page opens with `[Bug] Test bug prefill` in **Add a title** and your bug details + scrubbed diagnostics populated directly inside **Add a description**.

### Check Command Palette (`Ctrl+K` / `⌘K`) & Governance Files

10. Press `Esc` to close the modal, press `Ctrl+K` (or `⌘K` on macOS), and type `feedback`. Confirm quick actions appear to open **Share Feedback** or **Report a Bug**, and pressing `Enter` opens the modal.
11. Open `LICENSE`, `TRADEMARK.md`, `CONTRIBUTING.md`, `.github/PULL_REQUEST_TEMPLATE.md`, and `.github/ISSUE_TEMPLATE/` in the repository root and confirm the MIT + Trademark split and 100% Issues-Only policy read clearly.

## Handoff

- **Status:** **`In Review`** (ready for Reid's PR review and manual testing)
- **Branch:** `feat-feedback-and-oss-governance` (pushed to `origin`)
- **Pull Request:** [#7](https://github.com/ReidKimball/Dev-Launcher/pull/7)
- **Linear Issues:**
  - [REI-844](https://linear.app/reid-kimball/issue/REI-844/add-mit-trademarkmd-licensing-issues-only-contributing-policy-and) — verified **`In Review`**
  - [REI-845](https://linear.app/reid-kimball/issue/REI-845/add-topbar-feedback-and-bug-report-modal-rotating-local-applog-and) — verified **`In Review`**
- **Remaining:** Manual click-through in Reid's desktop/browser session; paste live Tally URL into `TALLY_FEEDBACK_URL` in `shared/feedbackLinks.ts` whenever Reid sets up his Tally form.
