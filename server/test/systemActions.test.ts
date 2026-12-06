import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadSettings, saveSettings } from '../src/config.js';
import {
  getAvailableIdes,
  getIdeIconPng,
  openFolder,
  openInIde,
  resolveIdeExecutable,
} from '../src/systemActions.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('systemActions & IDE configuration', () => {
  it('throws when opening a non-existent directory', () => {
    const missing = 'C:\\Users\\Reid\\Documents\\Programming\\__does_not_exist_12345__';
    expect(() => openFolder(missing)).toThrow(/Directory does not exist/);
    expect(() => openInIde(missing, { idePreset: 'vscode' })).toThrow(/Directory does not exist/);
  });

  it('lists built-in IDE presets plus Custom IDE and resolves presets cleanly', () => {
    const ides = getAvailableIdes();
    const ids = ides.map((i) => i.id);
    expect(ids).toEqual(
      expect.arrayContaining(['vscode', 'antigravity', 'devin', 'cursor', 'windsurf', 'custom'])
    );

    const vscode = resolveIdeExecutable({ idePreset: 'vscode' });
    expect(vscode.label).toBe('VS Code');
    expect(vscode.command.length).toBeGreaterThan(0);

    const antigravity = resolveIdeExecutable({ idePreset: 'antigravity' });
    expect(antigravity.label).toBe('Antigravity');

    const devin = resolveIdeExecutable({ idePreset: 'devin' });
    expect(devin.label).toBe('Devin');
  });

  it('validates and resolves custom IDE commands', () => {
    expect(() =>
      resolveIdeExecutable({ idePreset: 'custom', customIdeName: 'Zed', customIdeCommand: '' })
    ).toThrow(/Custom IDE command is empty/);

    const custom = resolveIdeExecutable({
      idePreset: 'custom',
      customIdeName: 'Zed',
      customIdeCommand: 'zed {path}',
    });
    expect(custom).toEqual({ label: 'Zed', command: 'zed {path}', useShell: true });
  });

  it('persists idePreset and keeps legacy config.json files compatible', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-launcher-cfg-'));
    tempDirs.push(dir);

    // Legacy config without idePreset defaults cleanly to vscode
    fs.writeFileSync(
      path.join(dir, 'config.json'),
      JSON.stringify({ rootFolders: [dir], ignoredFolders: [], port: 4111 })
    );
    const loadedLegacy = loadSettings(dir);
    expect(loadedLegacy.idePreset).toBe('vscode');

    // Save custom IDE selection and reload
    saveSettings(
      {
        ...loadedLegacy,
        idePreset: 'antigravity',
        customIdeName: '',
        customIdeCommand: '',
      },
      dir
    );
    const reloaded = loadSettings(dir);
    expect(reloaded.idePreset).toBe('antigravity');
  });

  it('extracts a valid PNG icon buffer from an installed Windows IDE executable', async () => {
    const installed = getAvailableIdes().find((i) => i.id !== 'custom' && i.installed);
    if (!installed || process.platform !== 'win32') return;
    expect(installed.iconUrl).toBe(`/api/ide-icon/${installed.id}`);
    const png = await getIdeIconPng(installed.id);
    expect(png).not.toBeNull();
    // Verify PNG magic signature 89 50 4E 47
    expect(png!.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });
});
