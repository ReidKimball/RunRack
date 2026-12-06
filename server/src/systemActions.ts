import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import type { IdeOption, IdePresetId, LauncherSettings } from '../../shared/types.js';

const iconCache = new Map<string, Buffer | null>();

interface IdePresetSpec {
  id: Exclude<IdePresetId, 'custom'>;
  label: string;
  windowsCandidates: (localAppData: string, programFiles: string) => string[];
  macApps: string[];
  cliFallback: string;
}

const IDE_PRESETS: IdePresetSpec[] = [
  {
    id: 'vscode',
    label: 'VS Code',
    windowsCandidates: (local, prog) => [
      path.join(local, 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(prog, 'Microsoft VS Code', 'Code.exe'),
      path.join(local, 'Programs', 'Microsoft VS Code Insiders', 'Code - Insiders.exe'),
    ],
    macApps: ['Visual Studio Code.app', 'Visual Studio Code - Insiders.app'],
    cliFallback: 'code',
  },
  {
    id: 't3code',
    label: 'T3 Code',
    windowsCandidates: (local, prog) => [
      path.join(local, 'Programs', 't3-code-desktop', 'T3 Code (Beta).exe'),
      path.join(local, 'Programs', 't3-code-desktop', 'T3 Code.exe'),
      path.join(prog, 't3-code-desktop', 'T3 Code (Beta).exe'),
      path.join(prog, 't3-code-desktop', 'T3 Code.exe'),
    ],
    macApps: ['T3 Code (Beta).app', 'T3 Code.app'],
    cliFallback: 't3',
  },
  {
    id: 'antigravity',
    label: 'Antigravity',
    windowsCandidates: (local, prog) => [
      path.join(local, 'Programs', 'Antigravity', 'Antigravity.exe'),
      path.join(prog, 'Antigravity', 'Antigravity.exe'),
      path.join(local, 'Programs', 'Antigravity IDE', 'Antigravity IDE.exe'),
    ],
    macApps: ['Antigravity.app', 'Antigravity IDE.app'],
    cliFallback: 'antigravity',
  },
  {
    id: 'antigravity-ide',
    label: 'Antigravity IDE',
    windowsCandidates: (local, prog) => [
      path.join(local, 'Programs', 'Antigravity IDE', 'Antigravity IDE.exe'),
      path.join(prog, 'Antigravity IDE', 'Antigravity IDE.exe'),
    ],
    macApps: ['Antigravity IDE.app'],
    cliFallback: 'antigravity',
  },
  {
    id: 'devin',
    label: 'Devin',
    windowsCandidates: (local, prog) => [
      path.join(local, 'Programs', 'Devin', 'Devin.exe'),
      path.join(prog, 'Devin', 'Devin.exe'),
      path.join(local, 'devin', 'cli', 'bin', 'devin.exe'),
    ],
    macApps: ['Devin.app'],
    cliFallback: 'devin',
  },
  {
    id: 'cursor',
    label: 'Cursor',
    windowsCandidates: (local, prog) => [
      path.join(local, 'Programs', 'cursor', 'Cursor.exe'),
      path.join(prog, 'cursor', 'Cursor.exe'),
    ],
    macApps: ['Cursor.app'],
    cliFallback: 'cursor',
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    windowsCandidates: (local, prog) => [
      path.join(local, 'Programs', 'Windsurf', 'Windsurf.exe'),
      path.join(local, 'Programs', 'Windsurf Next', 'Windsurf - Next.exe'),
      path.join(prog, 'Windsurf', 'Windsurf.exe'),
    ],
    macApps: ['Windsurf.app', 'Windsurf - Next.app'],
    cliFallback: 'windsurf',
  },
  {
    id: 'kiro',
    label: 'Kiro',
    windowsCandidates: (local, prog) => [
      path.join(local, 'Programs', 'Kiro', 'Kiro.exe'),
      path.join(prog, 'Kiro', 'Kiro.exe'),
    ],
    macApps: ['Kiro.app'],
    cliFallback: 'kiro',
  },
];

function getWindowsDirs(): { localAppData: string; programFiles: string } {
  return {
    localAppData: process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'),
    programFiles: process.env.ProgramFiles ?? 'C:\\Program Files',
  };
}

export function findMacAppBundle(
  appNames: string[],
  searchDirs: string[] = ['/Applications', path.join(os.homedir(), 'Applications')]
): string | undefined {
  for (const dir of searchDirs) {
    for (const appName of appNames) {
      const fullPath = path.join(dir, appName);
      if (fs.existsSync(fullPath)) {
        return fullPath;
      }
    }
  }
  return undefined;
}

export function parseMacInfoPlistIconFile(plistContent: string): string | null {
  const match = plistContent.match(
    /<key>\s*CFBundleIconFile\s*<\/key>\s*<string>\s*([^<]+?)\s*<\/string>/i
  );
  if (!match) return null;
  const raw = match[1].trim();
  if (!raw) return null;
  return raw.toLowerCase().endsWith('.icns') ? raw : `${raw}.icns`;
}

export function findMacAppIcnsPath(appBundlePath: string): string | null {
  const resourcesDir = path.join(appBundlePath, 'Contents', 'Resources');
  if (!fs.existsSync(resourcesDir)) return null;

  const plistPath = path.join(appBundlePath, 'Contents', 'Info.plist');
  if (fs.existsSync(plistPath)) {
    try {
      const content = fs.readFileSync(plistPath, 'utf-8');
      const iconFile = parseMacInfoPlistIconFile(content);
      if (iconFile) {
        const direct = path.join(resourcesDir, iconFile);
        if (fs.existsSync(direct)) return direct;
      }
    } catch {
      // Binary plist or unreadable; fall back to scanning Resources/*.icns
    }
  }

  try {
    const entries = fs
      .readdirSync(resourcesDir)
      .filter((name) => name.toLowerCase().endsWith('.icns'))
      .sort((a, b) => a.length - b.length);
    if (entries.length > 0) {
      return path.join(resourcesDir, entries[0]);
    }
  } catch {
    // ignore
  }
  return null;
}

export function getAvailableIdes(): IdeOption[] {
  const { localAppData, programFiles } = getWindowsDirs();
  const options: IdeOption[] = IDE_PRESETS.map((preset) => {
    let resolvedPath: string | undefined;
    if (process.platform === 'win32') {
      for (const candidate of preset.windowsCandidates(localAppData, programFiles)) {
        if (fs.existsSync(candidate)) {
          resolvedPath = candidate;
          break;
        }
      }
    } else if (process.platform === 'darwin') {
      resolvedPath = findMacAppBundle(preset.macApps);
    }
    return {
      id: preset.id,
      label: preset.label,
      installed: Boolean(resolvedPath),
      resolvedPath,
      iconUrl: resolvedPath ? `/api/ide-icon/${preset.id}` : undefined,
    };
  });

  options.push({
    id: 'custom',
    label: 'Custom IDE',
    installed: true,
  });

  return options;
}

export function extractMacAppIconPng(appBundlePath: string): Promise<Buffer | null> {
  const normalized = path.normalize(appBundlePath);
  if (iconCache.has(normalized)) {
    return Promise.resolve(iconCache.get(normalized) ?? null);
  }
  if (process.platform !== 'darwin' || !fs.existsSync(normalized)) {
    iconCache.set(normalized, null);
    return Promise.resolve(null);
  }

  const icnsPath = findMacAppIcnsPath(normalized);
  if (!icnsPath) {
    iconCache.set(normalized, null);
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const tmpOut = path.join(
      os.tmpdir(),
      `dev-launcher-icon-${Date.now()}-${Math.random().toString(36).slice(2)}.png`
    );
    execFile(
      '/usr/bin/sips',
      ['-s', 'format', 'png', '-z', '64', '64', icnsPath, '--out', tmpOut],
      { timeout: 6000 },
      (err) => {
        if (err || !fs.existsSync(tmpOut)) {
          iconCache.set(normalized, null);
          resolve(null);
          return;
        }
        try {
          const buf = fs.readFileSync(tmpOut);
          fs.rmSync(tmpOut, { force: true });
          const isPng =
            buf.length > 8 &&
            buf[0] === 0x89 &&
            buf[1] === 0x50 &&
            buf[2] === 0x4e &&
            buf[3] === 0x47;
          const result = isPng ? buf : null;
          iconCache.set(normalized, result);
          resolve(result);
        } catch {
          iconCache.set(normalized, null);
          resolve(null);
        }
      }
    );
  });
}

export function extractExeIconPng(exePath: string): Promise<Buffer | null> {
  const normalized = path.normalize(exePath);
  if (iconCache.has(normalized)) {
    return Promise.resolve(iconCache.get(normalized) ?? null);
  }
  if (process.platform === 'darwin') {
    return extractMacAppIconPng(normalized);
  }
  if (process.platform !== 'win32' || !fs.existsSync(normalized)) {
    iconCache.set(normalized, null);
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const escapedPath = normalized.replace(/'/g, "''");
    const psScript = [
      'Add-Type -AssemblyName System.Drawing;',
      `$p = '${escapedPath}';`,
      '$icon = [System.Drawing.Icon]::ExtractAssociatedIcon($p);',
      'if ($null -eq $icon) { exit 1 }',
      '$bmp = $icon.ToBitmap();',
      '$ms = New-Object System.IO.MemoryStream;',
      '$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png);',
      '[Convert]::ToBase64String($ms.ToArray());',
      '$ms.Dispose(); $bmp.Dispose(); $icon.Dispose();',
    ].join(' ');

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { windowsHide: true, timeout: 6000, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        const b64 = (stdout ?? '').trim();
        if (err || !b64) {
          iconCache.set(normalized, null);
          resolve(null);
          return;
        }
        try {
          const buf = Buffer.from(b64, 'base64');
          const isPng =
            buf.length > 8 &&
            buf[0] === 0x89 &&
            buf[1] === 0x50 &&
            buf[2] === 0x4e &&
            buf[3] === 0x47;
          const result = isPng ? buf : null;
          iconCache.set(normalized, result);
          resolve(result);
        } catch {
          iconCache.set(normalized, null);
          resolve(null);
        }
      }
    );
  });
}

export async function getIdeIconPng(
  idePreset: IdePresetId,
  settings?: Pick<LauncherSettings, 'customIdeCommand'>
): Promise<Buffer | null> {
  if (idePreset === 'custom') {
    const raw = (settings?.customIdeCommand ?? '').trim().replace(/^"|"$/g, '');
    if (raw && fs.existsSync(raw)) {
      return extractExeIconPng(raw);
    }
    return null;
  }
  const available = getAvailableIdes().find((i) => i.id === idePreset);
  if (!available?.resolvedPath) return null;
  return extractExeIconPng(available.resolvedPath);
}

export function resolveIdeExecutable(
  settings: Pick<LauncherSettings, 'idePreset' | 'customIdeName' | 'customIdeCommand'>
): {
  label: string;
  command: string;
  useShell: boolean;
  isMacAppBundle?: boolean;
} {
  if (settings.idePreset === 'custom') {
    const rawCmd = (settings.customIdeCommand ?? '').trim();
    if (!rawCmd) {
      throw new Error('Custom IDE command is empty. Set an executable or command in Settings.');
    }
    const label = (settings.customIdeName ?? '').trim() || 'Custom IDE';
    const unquoted = rawCmd.replace(/^"|"$/g, '');
    if (
      process.platform === 'darwin' &&
      unquoted.toLowerCase().endsWith('.app') &&
      fs.existsSync(unquoted)
    ) {
      return { label, command: unquoted, useShell: false, isMacAppBundle: true };
    }
    if (fs.existsSync(unquoted) && !rawCmd.includes('{path}')) {
      return { label, command: unquoted, useShell: false };
    }
    return { label, command: rawCmd, useShell: true };
  }

  const preset = IDE_PRESETS.find((p) => p.id === settings.idePreset) ?? IDE_PRESETS[0];
  if (process.platform === 'win32') {
    const { localAppData, programFiles } = getWindowsDirs();
    for (const candidate of preset.windowsCandidates(localAppData, programFiles)) {
      if (fs.existsSync(candidate)) {
        return { label: preset.label, command: candidate, useShell: false };
      }
    }
    return { label: preset.label, command: preset.cliFallback, useShell: true };
  }
  if (process.platform === 'darwin') {
    const appPath = findMacAppBundle(preset.macApps);
    if (appPath) {
      return { label: preset.label, command: appPath, useShell: false, isMacAppBundle: true };
    }
    return { label: preset.label, command: preset.cliFallback, useShell: true };
  }
  return { label: preset.label, command: preset.cliFallback, useShell: false };
}

export function resolveVsCodeExecutable(): { command: string; useShell: boolean } {
  const resolved = resolveIdeExecutable({ idePreset: 'vscode' });
  return { command: resolved.command, useShell: resolved.useShell };
}

export function openFolder(targetPath: string): void {
  const normalized = path.normalize(targetPath);
  if (!fs.existsSync(normalized)) {
    throw new Error(`Directory does not exist: ${normalized}`);
  }
  if (process.platform === 'win32') {
    const child = spawn('explorer.exe', [normalized], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
  } else {
    const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open';
    const child = spawn(cmd, [normalized], { detached: true, stdio: 'ignore' });
    child.unref();
  }
}

export interface TerminalLaunchSpec {
  label: string;
  command: string;
  args: string[];
  cwd?: string;
  windowsHide?: boolean;
}

/**
 * Checks if a path exists, including Windows Store App Execution Aliases (0-byte
 * NTFS reparse points like `WindowsApps\wt.exe`) where `fs.existsSync` returns false.
 */
function pathEntryExists(p: string): boolean {
  if (fs.existsSync(p)) return true;
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

export function resolveTerminalLaunch(
  targetPath: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  existsSyncImpl: (p: string) => boolean = pathEntryExists
): TerminalLaunchSpec {
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA ?? path.win32.join(os.homedir(), 'AppData', 'Local');
    const wtPath = path.win32.join(localAppData, 'Microsoft', 'WindowsApps', 'wt.exe');
    if (existsSyncImpl(wtPath)) {
      // wt.exe in WindowsApps is a 0-byte UWP App Execution Alias; launch via `cmd /c start ""`
      // so Windows ShellExecute resolves the alias and respects the user's default WT profile.
      return {
        label: 'Windows Terminal',
        command: 'cmd.exe',
        args: ['/c', 'start', '', 'wt.exe', '-d', targetPath],
        cwd: targetPath,
        windowsHide: true,
      };
    }

    const programFiles = env.ProgramFiles ?? 'C:\\Program Files';
    const pwshPath = path.win32.join(programFiles, 'PowerShell', '7', 'pwsh.exe');
    const hasPwsh = existsSyncImpl(pwshPath);
    const shellExe = hasPwsh ? pwshPath : 'powershell.exe';
    const escaped = targetPath.replace(/'/g, "''");
    return {
      label: hasPwsh ? 'PowerShell 7' : 'PowerShell',
      command: 'cmd.exe',
      args: [
        '/c',
        'start',
        '',
        shellExe,
        '-NoExit',
        '-Command',
        `Set-Location -LiteralPath '${escaped}'`,
      ],
      cwd: targetPath,
      windowsHide: true,
    };
  }

  if (platform === 'darwin') {
    return {
      label: 'Terminal',
      command: 'open',
      args: ['-a', 'Terminal', targetPath],
    };
  }

  const linuxCandidates: Array<{ bin: string; label: string; args: string[] }> = [
    { bin: 'x-terminal-emulator', label: 'Terminal', args: [] },
    { bin: 'gnome-terminal', label: 'GNOME Terminal', args: ['--working-directory', targetPath] },
    { bin: 'konsole', label: 'Konsole', args: ['--workdir', targetPath] },
    { bin: 'xfce4-terminal', label: 'Xfce Terminal', args: ['--working-directory', targetPath] },
    { bin: 'kitty', label: 'Kitty', args: ['--directory', targetPath] },
    { bin: 'alacritty', label: 'Alacritty', args: ['--working-directory', targetPath] },
    { bin: 'wezterm', label: 'WezTerm', args: ['start', '--cwd', targetPath] },
    { bin: 'xterm', label: 'xterm', args: [] },
  ];

  const pathDirs = (env.PATH ?? '/usr/bin:/bin:/usr/local/bin').split(':').filter(Boolean);
  for (const candidate of linuxCandidates) {
    for (const dir of pathDirs) {
      const fullBin = path.posix.join(dir, candidate.bin);
      if (existsSyncImpl(fullBin)) {
        return {
          label: candidate.label,
          command: fullBin,
          args: candidate.args,
          cwd: targetPath,
        };
      }
    }
  }

  return {
    label: 'Terminal',
    command: 'x-terminal-emulator',
    args: [],
    cwd: targetPath,
  };
}

export function openTerminal(targetPath: string): { label: string } {
  const normalized = path.normalize(targetPath);
  if (!fs.existsSync(normalized)) {
    throw new Error(`Directory does not exist: ${normalized}`);
  }
  const spec = resolveTerminalLaunch(normalized);
  const child = spawn(spec.command, spec.args, {
    cwd: spec.cwd,
    detached: true,
    stdio: 'ignore',
    windowsHide: spec.windowsHide ?? false,
  });
  child.unref();
  return { label: spec.label };
}

export function isT3CodeExecutable(command: string): boolean {
  const lower = command.toLowerCase();
  return (
    lower.includes('t3-code-desktop') ||
    lower.includes('t3 code') ||
    /(?:^|[\\/])t3(?:\.cmd|\.exe)?$/i.test(command.trim().replace(/^"|"$/g, ''))
  );
}

export function resolveT3CliShim(): string {
  const shimName = process.platform === 'win32' ? 't3.cmd' : 't3';
  const candidate = path.join(os.homedir(), '.t3', 'bin', shimName);
  if (fs.existsSync(candidate)) {
    return candidate;
  }
  return 't3';
}

function runT3AppOnce(shimPath: string, projectPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const quotedPath = `"${projectPath.replace(/"/g, '\\"')}"`;
    const cmd =
      shimPath === 't3'
        ? `t3 app ${quotedPath}`
        : `"${shimPath.replace(/"/g, '\\"')}" app ${quotedPath}`;

    const child = spawn(cmd, {
      shell: true,
      windowsHide: true,
      stdio: 'ignore',
    });

    const timeout = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      resolve(false);
    }, 8000);
    timeout.unref?.();

    child.once('error', () => {
      clearTimeout(timeout);
      resolve(false);
    });
    child.once('exit', (code) => {
      clearTimeout(timeout);
      resolve(code === 0);
    });
  });
}

function openInT3Code(projectPath: string, desktopAppPath?: string): void {
  const shimPath = resolveT3CliShim();

  void (async () => {
    const openedImmediately = await runT3AppOnce(shimPath, projectPath);
    if (openedImmediately) return;

    const appToLaunch =
      desktopAppPath && fs.existsSync(desktopAppPath)
        ? desktopAppPath
        : getAvailableIdes().find((i) => i.id === 't3code')?.resolvedPath;

    if (appToLaunch && fs.existsSync(appToLaunch)) {
      if (process.platform === 'darwin' && appToLaunch.toLowerCase().endsWith('.app')) {
        const child = spawn('open', ['-a', appToLaunch], {
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
      } else {
        const child = spawn(appToLaunch, [], {
          detached: true,
          stdio: 'ignore',
          windowsHide: false,
        });
        child.unref();
      }
    } else {
      return;
    }

    for (let attempt = 0; attempt < 12; attempt++) {
      await new Promise((r) => setTimeout(r, 1200));
      const ok = await runT3AppOnce(shimPath, projectPath);
      if (ok) return;
    }
  })();
}

export function openInIde(
  targetPath: string,
  settings: Pick<LauncherSettings, 'idePreset' | 'customIdeName' | 'customIdeCommand'>
): { label: string } {
  const normalized = path.normalize(targetPath);
  if (!fs.existsSync(normalized)) {
    throw new Error(`Directory does not exist: ${normalized}`);
  }
  const { label, command, useShell, isMacAppBundle } = resolveIdeExecutable(settings);

  // T3 Code opens projects via its `t3 app "<path>"` CLI shim rather than a positional exe arg
  if (settings.idePreset === 't3code' || isT3CodeExecutable(command)) {
    const appPath = !useShell && fs.existsSync(command) ? command : undefined;
    openInT3Code(normalized, appPath);
    return { label };
  }

  if (isMacAppBundle) {
    const child = spawn('open', ['-a', command, normalized], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    return { label };
  }

  if (useShell) {
    const quotedPath = `"${normalized.replace(/"/g, '\\"')}"`;
    const shellCmd = command.includes('{path}')
      ? command.replace(/\{path\}/g, quotedPath)
      : `${command} ${quotedPath}`;
    const child = spawn(shellCmd, {
      shell: true,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return { label };
  }

  const child = spawn(command, [normalized], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
  return { label };
}

export function openInVsCode(targetPath: string): void {
  openInIde(targetPath, { idePreset: 'vscode' });
}
