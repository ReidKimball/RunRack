import { describe, expect, it } from 'vitest';
import { openFolder, openInVsCode, resolveVsCodeExecutable } from '../src/systemActions.js';

describe('systemActions', () => {
  it('throws when opening a non-existent directory', () => {
    const missing = 'C:\\Users\\Reid\\Documents\\Programming\\__does_not_exist_12345__';
    expect(() => openFolder(missing)).toThrow(/Directory does not exist/);
    expect(() => openInVsCode(missing)).toThrow(/Directory does not exist/);
  });

  it('resolves VS Code executable cleanly on Windows without shell quoting issues', () => {
    const resolved = resolveVsCodeExecutable();
    expect(resolved.command.length).toBeGreaterThan(0);
    if (process.platform === 'win32' && resolved.command.endsWith('Code.exe')) {
      expect(resolved.useShell).toBe(false);
    }
  });
});
