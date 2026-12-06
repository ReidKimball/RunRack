import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { IdeOption, IdePresetId, LauncherSettings } from '../../shared/types.js';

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
    };
  });

  options.push({
    id: 'custom',
    label: 'Custom IDE',
    installed: true,
  });

  return options;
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

export function openInIde(
  targetPath: string,
  settings: Pick<LauncherSettings, 'idePreset' | 'customIdeName' | 'customIdeCommand'>
): { label: string } {
  const normalized = path.normalize(targetPath);
  if (!fs.existsSync(normalized)) {
    throw new Error(`Directory does not exist: ${normalized}`);
  }
  const { label, command, useShell } = resolveIdeExecutable(settings);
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
