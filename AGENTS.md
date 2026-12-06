# Dev Launcher — Agent Engineering Guide (`AGENTS.md`)

Dev Launcher is a cross-platform desktop app (**Windows, macOS, Linux**) built with **Electron + React/Vite (`client/`) + Node/TypeScript (`server/`)**.

---

## Cross-Platform Decision Rubric (Read Before Implementing)

Do **not** add unnecessary OS branching for OS-agnostic work, and do **not** ship Windows-only or macOS-only implementations on OS-sensitive seams. Use this 2-step gate before writing code:

### Step 1 — Classify the change using the Boundary Map

| Layer | Paths | Cross-Platform Rule |
| :--- | :--- | :--- |
| **OS-Agnostic (write once)** | `shared/`, `server/src/routes.ts`, `server/src/overrides.ts`, most of `client/src/` | Write standard platform-neutral TypeScript/React. Do **not** add `process.platform` checks unless an OS UI convention actually differs (e.g., `Ctrl K` vs `⌘K`, example file paths). |
| **OS-Sensitive Seams (must handle `win32`, `darwin`, `linux`)** | `server/src/shellEnv.ts`, `server/src/processManager.ts`, `server/src/portScanner.ts`, `server/src/systemActions.ts`, `server/src/discovery.ts`, `server/src/config.ts`, `electron/main.ts`, `electron-builder.yml`, `package.json` | Check all three OSes before coding. Implement the `win32` and POSIX (`darwin` / `linux`) counterparts together—never leave a Windows-only PowerShell/WMIC/registry or macOS-only `open`/`sips` path without its counterpart. |

### Step 2 — The 3-Question Pre-Code Gate

Before implementing a fix or feature, ask:
1. **Does this touch child processes, shells, `PATH`/env vars, PIDs/signals, ports, filesystem paths/executables, native IDE launching/icons, or Electron window/menu/tray/login-item/packaging?**
   - **No** → Implement once cleanly. No OS branching needed.
   - **Yes** → Handle Windows (`win32`), macOS (`darwin`), and Linux (`linux`) explicitly.
2. **Can the OS-specific parsing/resolution logic be extracted into pure exported functions?**
   - Extract parsers/resolvers (e.g., `parseUnixPsMemoryMb`, `parseNetstatListening`, `parseLoginShellPathOutput`, `detectMissingCommand`, `parseMacInfoPlistIconFile`) so they can be **unit-tested on any OS** without needing all three machines locally.
3. **What could fail when launched as a packaged GUI app (`.exe` / `.app`) instead of from a developer terminal?**
   - Always verify behavior under packaged/GUI conditions (stripped macOS `PATH`, hidden console windows on Windows, `app.isPackaged` asset/data paths, clean child-process shutdown on quit).

---

## Known Platform Gotchas

- **macOS GUI `PATH` is stripped:** Apps launched from Finder, `/Applications`, or the Dock only receive `/usr/bin:/bin:/usr/sbin:/sbin` (missing Homebrew `/opt/homebrew/bin`, `nvm`, `volta`, `fnm`, `bun`, `pyenv`, `~/.local/bin`). Always keep `hydrateShellPath()` (`server/src/shellEnv.ts`) running early in startup.
- **Process tree termination:**
  - Windows requires `taskkill /PID <pid> /T /F` (with `windowsHide: true`).
  - macOS/Linux require spawning detached (`detached: true`) and signaling the process group (`process.kill(-pid, 'SIGTERM')` with `SIGKILL` fallback).
- **Missing command detection:**
  - POSIX shells emit `command not found` and exit code `127`.
  - Windows `cmd.exe` emits `'foo' is not recognized as an internal or external command` and exit code `1`.
- **Virtual environments:** Check both `.venv/Scripts/python.exe` (Windows) and `.venv/bin/python3` / `.venv/bin/python` (macOS/Linux).
- **Electron macOS quirks:**
  - Removing the application menu on macOS breaks `Cmd+C`/`Cmd+V`/`Cmd+Q` in inputs—keep the native `Application` + `Edit` + `Window` menu on `darwin`.
  - macOS Menu Bar tray icons should be sized `18×18` and should not hijack left-click away from the context menu.
  - `T3 Code` ignores raw folder positional args; open projects via `~/.t3/bin/t3.cmd app "<path>"` (Windows) or `~/.t3/bin/t3 app "<path>"` (macOS/Linux) with cold-start retry.

---

## Verification Commands

Run these before opening or updating any PR:
```bash
npm run typecheck
npm test
npm run build
```

When changing OS-sensitive code, add or update platform-independent unit tests in `server/test/` covering both Windows and POSIX cases, and note in the PR/handoff any native GUI checks that require testing on the non-host OS.
