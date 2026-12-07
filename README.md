<p align="center">
  <img src="./brand/RunRack-color.svg" alt="RunRack" width="72" height="72" />
</p>

<h1 align="center">RunRack</h1>

<p align="center">
  <strong>One clean rack for running local dev projects on Windows, macOS, and Linux.</strong>
</p>

<p align="center">
  <a href="https://github.com/ReidKimball/RunRack/releases">Download</a> ·
  <a href="https://github.com/ReidKimball/RunRack/issues">Report a Bug</a> ·
  <a href="./CONTRIBUTING.md">Feedback &amp; Contributing</a>
</p>

---

Agentic coding agents empower you to create more projects than ever before. But this creates a mess of remembering folder paths to cd into, and all the commands to launch your development servers. It's a lot to manage, and you can't slow down.

Stop juggling terminal tabs, forgotten background processes, and port collisions. Point RunRack at your code folders and manage all of your local dev servers from one calm desktop app.

<p align="center">
  <img src="./docs/screenshots/runrack-dashboard.png" alt="RunRack main dashboard managing a multi-service full-stack project with live logs" width="100%" />
</p>

## Features

- **Automatic project discovery** — Scans your root folders and detects Node (`npm`, `pnpm`, `yarn`, `bun`), Python, and multi-service full-stack projects automatically, with per-project overrides when you need them.
- **One-click process control** — Start, stop, and restart individual services or entire projects with live color-coded logs, uptime, memory usage, and clickable `localhost` URL detection.
- **Port conflict & dependency recovery** — Spots ports already in use (with one-click kill) and flags missing packages with an inline install action.
- **Fast navigation** — Open any project straight into your preferred IDE (VS Code, Cursor, Windsurf, Antigravity, T3 Code, and more), jump anywhere with `Ctrl+K` / `⌘K`, and keep servers running cleanly from the system tray.

<table>
  <tr>
    <td width="27%" align="center" valign="top">
      <img src="./docs/screenshots/runrack-running-projects.png" alt="RunRack sidebar showing multiple running projects and Stop All control" />
      <br />
      <sub><strong>Multi-project status</strong> — Track active services across projects at a glance, or stop everything in one click.</sub>
    </td>
    <td width="73%" align="center" valign="top">
      <img src="./docs/screenshots/runrack-settings.png" alt="RunRack Settings modal showing auto-detected IDEs, launch at login, and watched root folders" />
      <br />
      <sub><strong>IDE &amp; folder setup</strong> — Auto-detected editors, Launch at Login, and watched project root folders.</sub>
    </td>
  </tr>
</table>

## Download

Grab the latest installer from the **[Releases page](https://github.com/ReidKimball/RunRack/releases)**:

- **Windows:** `RunRack Setup <version>.exe`
- **macOS:** `RunRack-<version>.dmg`
- **Linux:** `.AppImage` or `.deb`

> **Note:** Early public builds are not yet code-signed. On Windows, click **More info → Run anyway** on the SmartScreen prompt. On macOS, right-click the app and choose **Open** (or remove quarantine via `xattr -cr /Applications/RunRack.app`).

## Run from Source

Requires **Node.js 20+**.

```bash
git clone https://github.com/ReidKimball/RunRack.git
cd RunRack
npm install
npm run desktop
```

For hot-reloading web dev mode (`server` + `client`):

```bash
npm run dev
```

To build platform installers locally:

```bash
npm run dist:win      # Windows (.exe)
npm run dist:mac:all  # macOS Apple Silicon + Intel (.dmg)
npm run dist:linux    # Linux (.AppImage, .deb)
```

## Feedback & Contributing

RunRack is currently **Issues-only** during early alpha—bug reports and workflow feedback are very welcome via [GitHub Issues](https://github.com/ReidKimball/RunRack/issues) or the in-app feedback button. See [CONTRIBUTING.md](./CONTRIBUTING.md) for details.

## License

Source code is licensed under the [MIT License](./LICENSE). Product names, logos, and app icons are covered by [TRADEMARK.md](./TRADEMARK.md).
