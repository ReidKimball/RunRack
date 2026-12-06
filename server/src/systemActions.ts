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
    cliFallback: 'antigravity',
  },
  {
    id: 'antigravity-ide',
    label: 'Antigravity IDE',
    windowsCandidates: (local, prog) => [
      path.join(local, 'Programs', 'Antigravity IDE', 'Antigravity IDE.exe'),
      path.join(prog, 'Antigravity IDE', 'Antigravity IDE.exe'),
    ],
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
    cliFallback: 'devin',
  },
  {
    id: 'cursor',
    label: 'Cursor',
    windowsCandidates: (local, prog) => [
      path.join(local, 'Programs', 'cursor', 'Cursor.exe'),
      path.join(prog, 'cursor', 'Cursor.exe'),
    ],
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
    cliFallback: 'windsurf',
  },
  {
    id: 'kiro',
    label: 'Kiro',
    windowsCandidates: (local, prog) => [
      path.join(local, 'Programs', 'Kiro', 'Kiro.exe'),
      path.join(prog, 'Kiro', 'Kiro.exe'),
    ],
    cliFallback: 'kiro',
  },
];

function getWindowsDirs(): { localAppData: string; programFiles: string } {
  return {
    localAppData: process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'),
    programFiles: process.env.ProgramFiles ?? 'C:\\Program Files',
  };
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

export function extractExeIconPng(exePath: string): Promise<Buffer | null> {
  const normalized = path.normalize(exePath);
  if (iconCache.has(normalized)) {
    return Promise.resolve(iconCache.get(normalized) ?? null);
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
          const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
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

export function resolveIdeExecutable(settings: Pick<LauncherSettings, 'idePreset' | 'customIdeName' | 'customIdeCommand'>): {
  label: string;
  command: string;
  useShell: boolean;
} {
  if (settings.idePreset === 'custom') {
    const rawCmd = (settings.customIdeCommand ?? '').trim();
    if (!rawCmd) {
      throw new Error('Custom IDE command is empty. Set an executable or command in Settings.');
    }
    const label = (settings.customIdeName ?? '').trim() || 'Custom IDE';
    // If the user pointed directly to an existing .exe file without extra args, spawn directly
    const unquoted = rawCmd.replace(/^"|"$/g, '');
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

function openInT3Code(projectPath: string, desktopExePath?: string): void {
  const shimPath = resolveT3CliShim();

  void (async () => {
    // 1. If T3 Code is already running, `t3 app "<path>"` activates it and opens the exact project
    const openedImmediately = await runT3AppOnce(shimPath, projectPath);
    if (openedImmediately) return;

    // 2. Otherwise launch T3 Code desktop app first, then retry `t3 app "<path>"` until its control pipe is ready
    const exeToLaunch =
      desktopExePath && fs.existsSync(desktopExePath)
        ? desktopExePath
        : getAvailableIdes().find((i) => i.id === 't3code')?.resolvedPath;

    if (exeToLaunch && fs.existsSync(exeToLaunch)) {
      const child = spawn(exeToLaunch, [], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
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
  const { label, command, useShell } = resolveIdeExecutable(settings);

  // T3 Code opens projects via its `t3 app "<path>"` CLI shim rather than a positional exe arg
  if (settings.idePreset === 't3code' || isT3CodeExecutable(command)) {
    const exePath = !useShell && fs.existsSync(command) ? command : undefined;
    openInT3Code(normalized, exePath);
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
