import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadSettings, saveSettings } from '../src/config.js';
import { createDevLauncherApp } from '../src/index.js';
import type { ServerEvent } from '../../shared/types.js';
import {
  getAvailableIdes,
  getIdeIconPng,
  isT3CodeExecutable,
  openFolder,
  openInIde,
  resolveIdeExecutable,
  resolveT3CliShim,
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
      expect.arrayContaining([
        'vscode',
        't3code',
        'antigravity',
        'devin',
        'cursor',
        'windsurf',
        'custom',
      ])
    );

    const vscode = resolveIdeExecutable({ idePreset: 'vscode' });
    expect(vscode.label).toBe('VS Code');
    expect(vscode.command.length).toBeGreaterThan(0);

    const t3 = resolveIdeExecutable({ idePreset: 't3code' });
    expect(t3.label).toBe('T3 Code');
    expect(isT3CodeExecutable(t3.command)).toBe(true);
    expect(
      isT3CodeExecutable(
        'C:\\Users\\Reid\\AppData\\Local\\Programs\\t3-code-desktop\\T3 Code (Beta).exe'
      )
    ).toBe(true);
    expect(isT3CodeExecutable('C:\\Users\\Reid\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe')).toBe(false);
    expect(resolveT3CliShim().length).toBeGreaterThan(0);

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

  it('syncs launchAtLogin updates across AppInstance, config.json, and SSE snapshots', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-launcher-tray-sync-'));
    tempDirs.push(dir);
    let callbackValue: boolean | undefined;

    const instance = await createDevLauncherApp({
      dataDir: dir,
      enableWatcher: false,
      enableTelemetryPoll: false,
      onSettingsChanged: (next) => {
        callbackValue = next.launchAtLogin;
      },
    });

    try {
      const events: ServerEvent[] = [];
      instance.processManager.on('event', (evt: ServerEvent) => events.push(evt));

      expect(instance.getSettings().launchAtLogin).toBe(false);
      await instance.updateSettings({ launchAtLogin: true });

      expect(instance.getSettings().launchAtLogin).toBe(true);
      expect(callbackValue).toBe(true);
      expect(loadSettings(dir).launchAtLogin).toBe(true);
      expect(
        events.some((e) => e.type === 'snapshot' && e.data.settings.launchAtLogin === true)
      ).toBe(true);

      await instance.updateSettings({ launchAtLogin: false });
      expect(instance.getSettings().launchAtLogin).toBe(false);
      expect(callbackValue).toBe(false);
      expect(loadSettings(dir).launchAtLogin).toBe(false);
    } finally {
      await instance.close();
    }
  });
});
