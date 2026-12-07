# Contributing

Thank you for checking out **Dev Launcher** and helping make local multi-server development calmer and faster!

## Issues-Only Policy (Early Alpha)

Right now, **this project welcomes GitHub Issues and does not accept unsolicited external Pull Requests.**

Why Issues-Only during early alpha?

1. **Minimal, cohesive UX:** Dev Launcher is intentionally opinionated around calm progressive disclosure. Reviewing unrequested feature PRs or UI additions creates design drift and review overhead while core workflows are still settling.
2. **Cross-platform verification:** Every OS-sensitive seam must behave consistently across Windows, macOS, and Linux (both from a terminal and as a packaged GUI app).
3. **Unified copyright ownership:** Keeping core implementation authored directly by the maintainer avoids Contributor License Agreement (CLA) paperwork while keeping the open-source core 100% [MIT-licensed](./LICENSE).

If you spot a bug—even if you already know the exact 5-line fix—please **open an Issue** describing the problem and diagnosis rather than submitting a Pull Request. Every report is read carefully!

---

## How to Share Feedback or Report a Bug

### From Inside the App (Fastest)

Click the **Send feedback or report a bug** (**Megaphone** icon) button in the top-right bar (just left of the light/dark theme toggle), or press `Ctrl+K` / `⌘K` and type `feedback`:

- **Share Feedback tab:** Tell us what workflow friction slowed you down or what would make Dev Launcher 10x more useful.
- **Report a Bug tab:** Preview and copy **Scrubbed Local Diagnostics** in 1 click (`Copy Diagnostics` automatically replaces home folder paths with `~` and redacts tokens/keys—nothing ever leaves your machine unless you paste or submit it).

### Directly on GitHub

- **[Report a Bug](../../issues/new?template=bug_report.yml)** — Include your OS, app version, steps to reproduce, and output from **Copy Diagnostics** if available.
- **[Share a Feature or Workflow Idea](../../issues/new?template=feature_request.yml)** — Focus on the **workflow friction** you hit rather than prescribing a specific button right away.

---

## License & Trademarks

- Source code is licensed under the [MIT License](./LICENSE).
- Product names, logos, and app icons are governed separately by [TRADEMARK.md](./TRADEMARK.md).
