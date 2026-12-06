import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export function resolveVsCodeExecutable(): { command: string; useShell: boolean } {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
    const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files';
    const candidates = [
      path.join(localAppData, 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(programFiles, 'Microsoft VS Code', 'Code.exe'),
      path.join(localAppData, 'Programs', 'Microsoft VS Code Insiders', 'Code - Insiders.exe'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return { command: candidate, useShell: false };
      }
    }
    return { command: 'code', useShell: true };
  }
  return { command: 'code', useShell: false };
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

export function openInVsCode(targetPath: string): void {
  const normalized = path.normalize(targetPath);
  if (!fs.existsSync(normalized)) {
    throw new Error(`Directory does not exist: ${normalized}`);
  }
  const { command, useShell } = resolveVsCodeExecutable();
  if (useShell) {
    // Quote path safely when falling back to shell (handles spaces in folder names)
    const quoted = `"${normalized.replace(/"/g, '\\"')}"`;
    const child = spawn(`${command} ${quoted}`, {
      shell: true,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return;
  }

  const child = spawn(command, [normalized], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
}
