import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PATH_START_MARKER = '__DEV_LAUNCHER_PATH_START__';
const PATH_END_MARKER = '__DEV_LAUNCHER_PATH_END__';

let hasHydratedPath = false;

/**
 * Extracts a PATH string emitted between our start/end markers, ignoring any
 * noisy MOTD or shell initialization banners printed by ~/.zshrc or ~/.bashrc.
 */
export function parseLoginShellPathOutput(stdout: string): string | null {
  const startIdx = stdout.indexOf(PATH_START_MARKER);
  if (startIdx === -1) return null;
  const afterStart = startIdx + PATH_START_MARKER.length;
  const endIdx = stdout.indexOf(PATH_END_MARKER, afterStart);
  if (endIdx === -1) return null;
  const extracted = stdout.slice(afterStart, endIdx).trim();
  return extracted.length > 0 ? extracted : null;
}

/**
 * Merges ordered PATH strings / directory arrays into a single deduplicated PATH.
 * Earlier entries take priority. Uses case-insensitive dedupe on Windows.
 */
export function buildAugmentedPath(
  sources: Array<string | string[] | undefined>,
  platform: NodeJS.Platform = process.platform
): string {
  const delimiter = platform === 'win32' ? ';' : ':';
  const caseInsensitive = platform === 'win32';
  const seen = new Set<string>();
  const ordered: string[] = [];

  for (const source of sources) {
    if (!source) continue;
    const rawItems = Array.isArray(source) ? source : source.split(delimiter);
    for (const raw of rawItems) {
      const trimmed = raw.trim().replace(/^"(.*)"$/, '$1');
      if (!trimmed) continue;
      const key = caseInsensitive ? trimmed.toLowerCase() : trimmed;
      if (seen.has(key)) continue;
      seen.add(key);
      ordered.push(trimmed);
    }
  }

  return ordered.join(delimiter);
}

function compareSemverDesc(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .replace(/^v/i, '')
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function findLatestNvmBinDir(
  homeDir: string,
  readdirSyncImpl: (dir: string) => string[] = (dir) => fs.readdirSync(dir),
  existsSyncImpl: (p: string) => boolean = (p) => fs.existsSync(p)
): string | null {
  const versionsDir = path.posix.join(homeDir.replace(/\\/g, '/'), '.nvm', 'versions', 'node');
  if (!existsSyncImpl(versionsDir)) return null;
  try {
    const versions = readdirSyncImpl(versionsDir)
      .filter((entry) => /^v?\d+\.\d+/.test(entry))
      .sort(compareSemverDesc);
    for (const version of versions) {
      const binDir = path.posix.join(versionsDir, version, 'bin');
      if (existsSyncImpl(binDir)) return binDir;
    }
  } catch {
    // ignore unreadable nvm directory
  }
  return null;
}

/**
 * Returns common developer toolchain bin directories for the given OS.
 * Filtered by `existsSyncImpl` so nonexistent paths aren't added to PATH.
 */
export function getCommonToolchainPaths(
  platform: NodeJS.Platform = process.platform,
  homeDir: string = os.homedir(),
  env: NodeJS.ProcessEnv = process.env,
  existsSyncImpl: (p: string) => boolean = (p) => fs.existsSync(p),
  readdirSyncImpl: (dir: string) => string[] = (dir) => fs.readdirSync(dir)
): string[] {
  const candidates: string[] = [];

  if (platform === 'win32') {
    const appData = env.APPDATA;
    const localAppData = env.LOCALAPPDATA;
    if (appData) candidates.push(path.win32.join(appData, 'npm'));
    if (localAppData) {
      candidates.push(path.win32.join(localAppData, 'Volta', 'bin'));
      candidates.push(path.win32.join(localAppData, 'pnpm'));
    }
    candidates.push(
      path.win32.join(homeDir, '.bun', 'bin'),
      path.win32.join(homeDir, '.local', 'bin'),
      path.win32.join(homeDir, '.cargo', 'bin'),
      path.win32.join(homeDir, '.t3', 'bin')
    );
    return candidates.filter((dir) => existsSyncImpl(dir));
  }

  const normalizedHome = homeDir.replace(/\\/g, '/');
  if (platform === 'darwin') {
    candidates.push('/opt/homebrew/bin', '/opt/homebrew/sbin');
  }
  candidates.push(
    '/usr/local/bin',
    '/usr/local/sbin',
    path.posix.join(normalizedHome, '.volta', 'bin'),
    path.posix.join(normalizedHome, '.fnm', 'current', 'bin'),
    path.posix.join(normalizedHome, '.nodenv', 'shims'),
    path.posix.join(normalizedHome, '.asdf', 'shims'),
    path.posix.join(normalizedHome, '.local', 'share', 'mise', 'shims'),
    path.posix.join(normalizedHome, '.bun', 'bin'),
    path.posix.join(normalizedHome, '.local', 'bin'),
    path.posix.join(normalizedHome, '.cargo', 'bin'),
    path.posix.join(normalizedHome, '.pyenv', 'shims'),
    path.posix.join(normalizedHome, '.t3', 'bin')
  );

  const nvmBin = findLatestNvmBinDir(normalizedHome, readdirSyncImpl, existsSyncImpl);
  if (nvmBin) {
    candidates.push(nvmBin);
  }

  return candidates.filter((dir) => existsSyncImpl(dir));
}

function queryUnixLoginShellPath(platform: NodeJS.Platform): string | null {
  const defaultShell = platform === 'darwin' ? '/bin/zsh' : '/bin/bash';
  const shell = process.env.SHELL && fs.existsSync(process.env.SHELL)
    ? process.env.SHELL
    : fs.existsSync(defaultShell)
      ? defaultShell
      : '/bin/sh';

  const probeCmd = `printf "${PATH_START_MARKER}%s${PATH_END_MARKER}" "$PATH"`;
  const attempts: string[][] = [
    ['-ilc', probeCmd],
    ['-lc', probeCmd],
  ];

  for (const args of attempts) {
    try {
      const stdout = execFileSync(shell, args, {
        encoding: 'utf-8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const parsed = parseLoginShellPathOutput(stdout);
      if (parsed) return parsed;
    } catch {
      // Try next fallback flag set
    }
  }
  return null;
}

/**
 * Hydrates `process.env.PATH` once at app startup so GUI-launched apps (especially
 * macOS .app bundles launched from Finder/Applications/Dock, which only receive
 * `/usr/bin:/bin:/usr/sbin:/sbin`) can resolve `npm`, `pnpm`, `bun`, `python3`, `uv`, etc.
 */
export function hydrateShellPath(options?: { force?: boolean }): string {
  if (hasHydratedPath && !options?.force) {
    return process.env.PATH ?? '';
  }
  hasHydratedPath = true;

  const platform = process.platform;
  const fallbackDirs = getCommonToolchainPaths(platform);

  if (platform === 'win32') {
    // Windows GUI apps already inherit System + User PATH from the Registry.
    // Append any existing user-space tool shims at lowest priority.
    const nextPath = buildAugmentedPath([process.env.PATH, fallbackDirs], 'win32');
    process.env.PATH = nextPath;
    return nextPath;
  }

  const loginShellPath = queryUnixLoginShellPath(platform);
  const nextPath = buildAugmentedPath(
    [loginShellPath ?? undefined, process.env.PATH, fallbackDirs],
    platform
  );
  process.env.PATH = nextPath;
  return nextPath;
}

/**
 * Builds a clean child environment for launched project dev servers & installers.
 * Strips `npm_*` lifecycle variables and any `node_modules/.bin` entries inherited
 * when Dev Launcher itself is started via `npm run desktop` / `npm run dev` so
 * managed projects never accidentally execute Dev Launcher's own vite/tsc/tsx binaries.
 */
export function buildCleanChildEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined) continue;
    const lowerKey = key.toLowerCase();
    if (
      lowerKey.startsWith('npm_lifecycle_') ||
      lowerKey.startsWith('npm_package_') ||
      lowerKey.startsWith('npm_config_') ||
      lowerKey === 'npm_execpath' ||
      lowerKey === 'npm_node_execpath' ||
      lowerKey === 'npm_command' ||
      lowerKey === 'init_cwd'
    ) {
      continue;
    }
    clean[key] = value;
  }

  const delimiter = platform === 'win32' ? ';' : ':';
  const pathKey =
    Object.keys(clean).find((k) => k.toLowerCase() === 'path') ??
    (platform === 'win32' ? 'Path' : 'PATH');
  const rawPath = clean[pathKey];
  if (rawPath) {
    const filtered = rawPath
      .split(delimiter)
      .filter((entry) => {
        const norm = entry.trim().replace(/\\/g, '/').toLowerCase();
        if (!norm) return false;
        // Strip inherited project-local node_modules/.bin paths (npm injects them into scripts)
        return !norm.includes('/node_modules/.bin');
      });
    clean[pathKey] = filtered.join(delimiter);
  }

  clean.FORCE_COLOR = '0';
  clean.NO_COLOR = '1';
  return clean;
}

function extractCommandToken(commandLine?: string): string | null {
  if (!commandLine) return null;
  const trimmed = commandLine.trim();
  if (!trimmed) return null;
  const quoted = trimmed.match(/^["']([^"']+)["']/);
  if (quoted) return path.basename(quoted[1]);
  const first = trimmed.split(/\s+/)[0];
  return first ? path.basename(first) : null;
}

/**
 * Detects whether a failed service exited because its executable was missing from PATH.
 * Handles both POSIX (`command not found` / exit 127) and Windows (`is not recognized`).
 */
export function detectMissingCommand(
  outputLines: string[],
  exitCode: number | null,
  fallbackCommand?: string
): string | null {
  for (const rawLine of outputLines) {
    const line = rawLine.trim();
    if (!line) continue;

    // POSIX zsh: "zsh:1: command not found: npm" (check before sh/bash colon pattern)
    const zshMatch = line.match(/command not found:\s*([^\s:]+)/i);
    if (zshMatch?.[1]) return zshMatch[1];

    // POSIX sh/bash: "/bin/sh: npm: command not found" or "bash: line 1: pnpm: command not found"
    const shMatch = line.match(/:\s*([^\s:]+):\s*command not found\b/i);
    if (shMatch?.[1]) return shMatch[1];

    // Windows cmd.exe: "'npm' is not recognized as an internal or external command"
    const cmdMatch = line.match(/['"]?([^\s'"]+)['"]?\s+is not recognized as an internal or external command/i);
    if (cmdMatch?.[1]) return cmdMatch[1];

    // Windows PowerShell: "The term 'npm' is not recognized as the name of a cmdlet..."
    const psMatch = line.match(/The term ['"]([^'"]+)['"] is not recognized/i);
    if (psMatch?.[1]) return psMatch[1];
  }

  if (exitCode === 127) {
    return extractCommandToken(fallbackCommand) ?? 'command';
  }

  return null;
}

export function formatMissingCommandHint(
  commandName: string,
  platform: NodeJS.Platform = process.platform
): string {
  const lower = commandName.toLowerCase();
  const installTip = ['npm', 'npx', 'node', 'pnpm', 'yarn'].includes(lower)
    ? platform === 'darwin'
      ? 'Install Node.js (e.g., `brew install node` or nodejs.org)'
      : 'Install Node.js (nodejs.org)'
    : ['python', 'python3', 'uvicorn', 'pip', 'uv'].includes(lower)
      ? 'Install Python / activate its virtual environment'
      : `Verify "${commandName}" is installed and on your PATH`;

  return `"${commandName}" was not found in PATH. ${installTip}, then restart Dev Launcher if you just installed it.`;
}
