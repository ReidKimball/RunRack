import fs from 'node:fs';
import { spawn } from 'node:child_process';

export function openFolder(targetPath: string): void {
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Directory does not exist: ${targetPath}`);
  }
  if (process.platform === 'win32') {
    const child = spawn('explorer.exe', [targetPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
  } else {
    const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open';
    const child = spawn(cmd, [targetPath], { detached: true, stdio: 'ignore' });
    child.unref();
  }
}

export function openInVsCode(targetPath: string): void {
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Directory does not exist: ${targetPath}`);
  }
  if (process.platform === 'win32') {
    const child = spawn('cmd.exe', ['/d', '/s', '/c', 'code', targetPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } else {
    const child = spawn('code', [targetPath], { detached: true, stdio: 'ignore' });
    child.unref();
  }
}
