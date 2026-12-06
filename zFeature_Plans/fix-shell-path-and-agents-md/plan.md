# Fix macOS GUI PATH Hydration, Cross-Platform Missing-Command Hints & Add `AGENTS.md`

Branch: `fix-shell-path-and-agents-md`
Linear project: [Dev Launcher](https://linear.app/reid-kimball/project/dev-launcher-aca3b8c61ee3)
Issues: [REI-842](https://linear.app/reid-kimball/issue/REI-842/fix-macos-gui-path-hydration-cross-platform-missing-command-hints-and)

## Approved behavior

1. **Cross-platform startup `PATH` hydration (`server/src/shellEnv.ts`):**
   - On macOS/Linux, resolves the user's login shell `PATH` (`$SHELL -ilc` with `-lc` fallback and 3s timeout, stripping shell banner/MOTD noise via start/end markers) and merges existing-on-disk common developer toolchain directories (`/opt/homebrew/bin`, `/usr/local/bin`, newest `~/.nvm/versions/node/v*/bin`, `~/.volta/bin`, `~/.fnm/current/bin`, `~/.bun/bin`, `~/.local/bin`, `~/.cargo/bin`, `~/.pyenv/shims`, `~/.asdf/shims`, `~/.local/share/mise/shims`, `~/.t3/bin`) into `process.env.PATH` once at app startup.
   - On Windows, preserves the inherited System + User Registry `PATH` (no slow shell spawn) and safely appends any existing user-space tool shims (`%APPDATA%\npm`, `%LOCALAPPDATA%\Volta\bin`, `%LOCALAPPDATA%\pnpm`, `~/.bun/bin`, `~/.local/bin`, `~/.cargo/bin`, `~/.t3/bin`) using case-insensitive deduplication.
   - Invoked early in both `electron/main.ts` and `server/src/index.ts`.
2. **Cross-platform missing-command detection & friendly hint (`server/src/shellEnv.ts`, `server/src/processManager.ts`):**
   - Detects both POSIX (`command not found` / exit code `127`) and Windows (`'cmd' is not recognized as an internal or external command` / PowerShell `The term '...' is not recognized`) failures.
   - Replaces opaque `Exited with code 127` errors with a clear, actionable hint in both the log console and `service.lastError`.
3. **Repo-root `AGENTS.md`:**
   - Adds a concise engineering guide at the root of `dev launcher` with an explicit **Cross-Platform Decision Rubric** (OS-agnostic vs. OS-sensitive Boundary Map, 3-question Pre-Code Gate, Known Platform Gotchas, and verification requirements).

## Scope boundaries

- **In scope:** Startup `PATH` hydration, cross-platform missing-command hints, repo-root `AGENTS.md`, and cross-platform unit tests.
- **Out of scope:** Installing Node.js/Python runtimes on behalf of users, or per-project `.nvmrc` auto-switching.

## Implementation

- `server/src/shellEnv.ts`: New cross-platform shell `PATH` hydrator + missing-command detector/formatter.
- `electron/main.ts` & `server/src/index.ts`: Call `hydrateShellPath()` during startup.
- `server/src/processManager.ts`: Track recent output lines per running handle and emit actionable missing-command hints + `service.lastError` on failed exit.
- `AGENTS.md`: Root agent guide with cross-platform Boundary Map, 3-question Pre-Code Gate, and Known Platform Gotchas.
- `server/test/shellEnv.test.ts`: Cross-platform unit tests for marker parsing, PATH deduplication (`darwin` & `win32`), `nvm` version selection, POSIX + Windows missing-command detection, and hint formatting.

## Verification

- `npm run typecheck` — 0 errors across `server/`, `client/`, and `electron/`.
- `npm test` — full Vitest suite including `shellEnv.test.ts`.
- `npm run build` — production client, server, and Electron builds.

## Results

- `npm run typecheck` — passed (0 errors across `server/`, `client/`, and `electron/`).
- `npm test` — 7 test files, **28/28 tests passed** (including `shellEnv.test.ts` covering login-shell marker parsing, `darwin`/`win32` PATH deduplication, newest `nvm` Node bin selection, POSIX + Windows missing-command detection, and hint formatting).
- `npm run build` — passed (`client/dist`, `server/dist`, `electron/dist`).
- Limitations: Native macOS Finder/Applications launch verification (`npm run dist:mac` → launch from `/Applications` → start `npm run dev`) requires testing on Reid's Mac.

## Manual testing

### Verify on macOS (packaged `.app` launched from Finder / Applications)

1. Pull latest changes on your Mac and rebuild the `.dmg`:

```bash
cd Dev-Launcher
git pull origin fix-shell-path-and-agents-md
npm install && npm run dist:mac
```

2. Install the rebuilt `Dev Launcher.app` into `/Applications` and launch it directly from **Finder / Applications** (not from Terminal).
3. Start a Node/Vite project (`npm run dev`). Confirm it launches cleanly without `/bin/sh: npm: command not found` (exit code 127) and streams live logs + clickable `localhost:PORT ↗` link.
4. *(Optional negative test)* Temporarily add a custom service with a bogus command like `nonexistent-tool-xyz --version` and click Start. Confirm the console and error banner show a clear missing-command hint rather than just `Process exited with code 127`.

### Verify on Windows

5. Start a real project in Dev Launcher and confirm no regressions.
6. *(Optional negative test)* Start a service with a bogus command and confirm the friendly missing-command hint appears for Windows `is not recognized` output too.

## Handoff

- **Status:** **`Done`**
- **Pull Request:** [#5](https://github.com/ReidKimball/Dev-Launcher/pull/5) (merged to `main` at `48eff5e`; branch `fix-shell-path-and-agents-md` deleted)
- **Linear Issue:** [REI-842](https://linear.app/reid-kimball/issue/REI-842/fix-macos-gui-path-hydration-cross-platform-missing-command-hints-and) — verified **`Done`**
