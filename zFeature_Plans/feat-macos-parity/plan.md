# Add macOS Parity (IDE Detection/Icons, RAM Telemetry, Python Venvs, Cmd Shortcuts & DMG Packaging)

Branch: `feat-macos-parity`
Linear project: [Dev Launcher](https://linear.app/reid-kimball/project/dev-launcher-aca3b8c61ee3)
Issues: [REI-836](https://linear.app/reid-kimball/issue/REI-836/add-macos-parity-ide-detectionicons-ram-telemetry-python-venvs-cmd)

## Approved behavior

1. **macOS IDE Detection, Launching & Native App Icons:**
   - Auto-detects installed `.app` bundles under `/Applications` and `~/Applications` for **VS Code**, **T3 Code**, **Antigravity**, **Antigravity IDE**, **Devin**, **Cursor**, **Windsurf**, and **Kiro** (plus Custom `.app` paths).
   - Launches projects via `open -a "<App>" "<path>"` (and `~/.t3/bin/t3 app "<path>"` with cold-start `open -a` + retry for **T3 Code**).
   - Extracts `.icns` icons from `.app` bundles to cached 64×64 PNGs via macOS's built-in `sips` so native Mac app icons render in Settings and the project header.
2. **macOS/Linux Process-Tree RAM Telemetry & Clean Shutdown:**
   - Queries process-tree RSS via `ps -eo pid=,ppid=,rss=` on macOS/Linux so server cards show live uptime + MB telemetry.
   - Terminates detached process groups (`SIGTERM` with `SIGKILL` fallback) cleanly on stop/quit.
3. **macOS/Linux Python Venv & Default Root Folder Discovery:**
   - Checks `.venv/bin/python` and `.venv/bin/python3` alongside Windows `.venv/Scripts/python.exe`, falling back to `python3` on macOS/Linux.
   - Auto-selects the first existing default root folder (`~/Documents/Programming`, `~/Projects`, `~/Developer`, `~/Code`, or `~/Documents`).
4. **Native macOS Electron UX & DMG Packaging:**
   - Native macOS Application + Edit menu so `Cmd+C`, `Cmd+V`, `Cmd+A`, and `Cmd+Q` work inside inputs and modals.
   - Menu Bar tray icon sizing (`18×18`), `openAsHidden` login item flag, `⌘K` shortcut hint on macOS, OS-appropriate folder placeholder in Settings, and `dist:mac` / `dist:mac:all` scripts in `package.json`.

## Scope boundaries

- **In scope:** Full macOS backend/Electron/UI parity, cross-platform unit tests, and zero regressions on Windows.
- **Out of scope:** Apple Developer Program code signing / notarization (`$99/yr`) and GitHub Actions CI release automation (deferred until public distribution).

## Implementation

- `server/src/config.ts`: Cross-platform `resolveDefaultRootFolder()`.
- `server/src/discovery.ts`: Unix `.venv/bin/python(3)` detection + `python3` fallback.
- `server/src/processManager.ts`: `parseUnixPsMemoryMb()` + `ps -eo pid=,ppid=,rss=` telemetry poller + robust Unix process-group kill.
- `server/src/systemActions.ts`: `macApps` presets, `/Applications` & `~/Applications` lookup, `open -a` launcher, T3 Code macOS cold-start support, and `sips`-backed `.icns` → PNG icon extraction.
- `electron/main.ts`: macOS native Application/Edit menu, Menu Bar tray sizing, `openAsHidden` login item, and Dock show on restore.
- `client/src/components/TopBar.tsx` & `SettingsModal.tsx`: `⌘K` on macOS and Mac-friendly path placeholder.
- `package.json`: `"author": "Reid Kimball"` and `dist:mac:all` script.
- `server/test/macosParity.test.ts`: Unit tests for Unix `ps` RAM tree summing, `Info.plist` icon extraction parsing, and Unix `.venv/bin/python3` discovery.

## Verification

- `npm run typecheck` — 0 errors across `server/`, `client/`, and `electron/`.
- `npm test` — full Vitest suite including new `macosParity.test.ts`.
- `npm run build` — production client, server, and Electron builds.

## Results

- `npm run typecheck` — passed (0 errors across `server/`, `client/`, and `electron/`).
- `npm test` — 6 test files, 20/20 tests passed (including `macosParity.test.ts` verifying Unix `ps` RSS tree summing, `Info.plist` `.icns` icon parsing & bundle lookup, and `.venv/bin/python3` detection).
- `npm run build` — passed (`client/dist`, `server/dist`, `electron/dist`).
- Limitations: Running `npm run dist:mac` and verifying macOS Menu Bar tray, `sips` `.icns` icon conversion, `open -a` IDE launches, and `.dmg` installation must be performed directly on Reid's Mac.

## Manual testing

### Build and install on your Mac

1. Open **Terminal** on your Mac and clone (or pull) the repository:

```bash
git clone https://github.com/ReidKimball/Dev-Launcher.git
cd Dev-Launcher
git checkout feat-macos-parity
npm install
npm run dist:mac
```

2. Open `release/` in Finder, double-click the generated `Dev Launcher-2.0.0-*.dmg`, drag **Dev Launcher** into **Applications**, and launch it (or test immediately via `npm run desktop`).

### Verify macOS Discovery, Native IDE Icons, and Launching

3. Confirm **Dev Launcher** opens cleanly with a **⌘K** hint in the centered search bar and discovers your local projects (add your preferred root folder in **Settings → General** if different from the auto-picked default).
4. Open **Settings → General → DEFAULT IDE**. Confirm installed Mac apps (such as **VS Code**, **Cursor**, **T3 Code**, **Antigravity**, etc.) display their native macOS app icons and green detected dots.
5. Select an installed IDE, click **Save Changes**, press `Esc`, and click the IDE button in the project header. Confirm the IDE opens directly onto that project folder.
6. Test `Cmd+C` and `Cmd+V` inside the **Settings** folder input and **Edit Services** modal to confirm native macOS clipboard shortcuts work.

### Verify Live Servers, RAM Telemetry, Menu Bar Tray & Stop

7. Click the Play button on any project. Confirm the server card displays a clickable `localhost:PORT ↗` link (which opens in your default browser) and live uptime + MB memory telemetry within ~5 seconds.
8. Click the red window close button. Confirm the window hides cleanly while the green hexagon **Dev Launcher** icon remains in your macOS Menu Bar showing the active server count.
9. Click the Menu Bar icon → **Quit Dev Launcher** and confirm active dev servers stop cleanly.

## Handoff

- **Status:** **`Done`**
- **Pull Request:** [#3](https://github.com/ReidKimball/Dev-Launcher/pull/3) (merged to `main` at `c5760d1`; branch `feat-macos-parity` deleted)
- **Linear Issue:** [REI-836](https://linear.app/reid-kimball/issue/REI-836/add-macos-parity-ide-detectionicons-ram-telemetry-python-venvs-cmd) — verified **`Done`**
