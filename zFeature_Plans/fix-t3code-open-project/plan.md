# Fix opening projects in T3 Code via `t3 app` CLI + built-in T3 Code preset

Branch: `fix-t3code-open-project`
Linear project: [Dev Launcher](https://linear.app/reid-kimball/project/dev-launcher-aca3b8c61ee3)
Issues: [REI-831](https://linear.app/reid-kimball/issue/REI-831/fix-opening-projects-in-t3-code-via-t3-app-cli-add-built-in-t3-code)

## Approved behavior

1. **Built-in T3 Code preset:** **T3 Code** appears directly in **Settings → DEFAULT IDE** with its native `T3` Windows app icon extracted from `T3 Code (Beta).exe` (or `T3 Code.exe`) and green detected indicator.
2. **Opens the exact project (whether T3 Code is already running or closed):**
   - Clicking **T3 Code** on any project invokes T3 Code's bundled CLI shim (`~/.t3/bin/t3.cmd app "<project-path>"`) which sends an `open-workspace` IPC request to the running T3 Code desktop app.
   - If T3 Code is not running yet, Dev Launcher launches `T3 Code (Beta).exe` and retries `t3 app "<project-path>"` until T3 Code finishes booting and opens the exact project.
3. **Backwards-compatible with Custom IDE:** Existing users who configured `Custom IDE` pointing at `T3 Code (Beta).exe` automatically get the same `t3 app` project-opening behavior without needing to reconfigure.

## Scope boundaries

- **In scope:** Adding `t3code` preset + icon, `openInT3Code` CLI shim + cold-start retry logic, Custom IDE detection for T3 Code executables, unit tests, and rebuilding `Dev Launcher Setup 2.0.0.exe`.
- **Out of scope:** Changing other IDE launchers (VS Code, Antigravity, Devin, Cursor, Windsurf, Kiro already accept positional folder paths directly).

## Implementation

- `shared/types.ts` & `server/src/config.ts`: Add `'t3code'` to `IdePresetId` and `VALID_IDE_PRESETS`.
- `server/src/systemActions.ts`:
  - Add `t3code` preset pointing to `%LOCALAPPDATA%\Programs\t3-code-desktop\T3 Code (Beta).exe` (and `T3 Code.exe`).
  - Add `resolveT3CliShim()`, `isT3CodeExecutable()`, and `openInT3Code()` (runs `t3 app "<path>"`, and if unreachable, spawns `T3 Code (Beta).exe` and retries `t3 app "<path>"` until T3 Code opens the project).
- `server/test/systemActions.test.ts`: Add tests verifying `t3code` preset discovery/icon, `isT3CodeExecutable()`, `resolveT3CliShim()`, and `t3 app` command formatting with spaces.

## Verification

- `npm run typecheck`, `npm test`, `npm run build`, and `npx electron-builder --win`.
- Live verification of `C:\Users\Reid\.t3\bin\t3.cmd app` help/execution path.

## Results

- `npm run typecheck` — passed (0 errors across `server/`, `client/`, and `electron/`).
- `npm test` — 5 test files, 17/17 tests passed (including `t3code` preset discovery, `isT3CodeExecutable`, `resolveT3CliShim`, and native icon extraction).
- `npm run build` — passed (`client/dist`, `server/dist`, `electron/dist`).
- `npx electron-builder --win` — built `release/Dev Launcher Setup 2.0.0.exe`.
- Limitations: End-to-end opening of T3 Code on Reid's visible desktop (`WinSta0\Default`) both when already open and when closed remains for Reid's desktop check.

## Manual testing

### Install updated build

1. Right-click the Dev Launcher System Tray icon and click **Quit Dev Launcher**.
2. Run `C:\Users\Reid\Documents\Programming\dev launcher\release\Dev Launcher Setup 2.0.0.exe` to update the installed desktop app.
3. Launch **Dev Launcher**.

### Verify T3 Code preset & opening projects (already running)

4. Click **Settings** in the top-right header. Under **DEFAULT IDE**, confirm **T3 Code** appears as a built-in preset with its `T3` icon and a green detected dot.
5. Select **T3 Code** and click **Save Changes**, then press `Esc`.
6. Select a project (e.g., `spline-fight`) in the left sidebar and click the **T3 Code** button in the project header.
7. Confirm T3 Code comes to the foreground and switches directly to (or creates/opens) the `spline-fight` project.

### Verify opening projects when T3 Code is closed

8. Close T3 Code completely.
9. In Dev Launcher, select a project (e.g., `financial-copilot`) and click **T3 Code**.
10. Confirm T3 Code launches and, once loaded (~2–4 seconds), automatically opens onto `financial-copilot`.

## Handoff

- **Status:** Shipped and merged to `main`.
- **Pull Request:** [#2](https://github.com/ReidKimball/Dev-Launcher/pull/2) (`MERGED`)
- **Merge Commit:** `bea94b317659483d5c7b4d06de9257a8f1f21904` (`bea94b3`)
- **Linear Issue:** [REI-831](https://linear.app/reid-kimball/issue/REI-831/fix-opening-projects-in-t3-code-via-t3-app-cli-add-built-in-t3-code) — verified **`Done`**
- **Branch Cleanup:** `fix-t3code-open-project` deleted locally and on `origin`.
- **Windows Installer:** `C:\Users\Reid\Documents\Programming\dev launcher\release\Dev Launcher Setup 2.0.0.exe`
