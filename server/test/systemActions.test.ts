import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  getDefaultDataDir,
  loadSettings,
  migrateLegacyDataFiles,
  saveSettings,
} from '../src/config.js';
import { createRunRackApp } from '../src/index.js';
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
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-cfg-'));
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

  it('resolves .runrack-data by default, falls back to existing .dev-launcher-data, and migrates packaged legacy files', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-datadir-'));
    tempDirs.push(base);

    // 1. Clean workspace -> .runrack-data
    expect(getDefaultDataDir(base)).toBe(path.join(base, '.runrack-data'));

    // 2. Legacy .dev-launcher-data exists and .runrack-data does not -> falls back seamlessly
    const legacyDir = path.join(base, '.dev-launcher-data');
    fs.mkdirSync(legacyDir);
    fs.writeFileSync(
      path.join(legacyDir, 'config.json'),
      JSON.stringify({ rootFolders: [base], ignoredFolders: [], port: 4222, idePreset: 'cursor' })
    );
    expect(getDefaultDataDir(base)).toBe(legacyDir);
    expect(loadSettings(getDefaultDataDir(base)).idePreset).toBe('cursor');

    // 3. Once .runrack-data exists, it takes precedence
    const preferredDir = path.join(base, '.runrack-data');
    fs.mkdirSync(preferredDir);
    expect(getDefaultDataDir(base)).toBe(preferredDir);

    // 4. migrateLegacyDataFiles copies config.json & overrides.json without overwriting existing files
    const pkgLegacy = path.join(base, 'AppData', 'Dev Launcher');
    const pkgTarget = path.join(base, 'AppData', 'RunRack');
    fs.mkdirSync(pkgLegacy, { recursive: true });
    fs.writeFileSync(path.join(pkgLegacy, 'config.json'), JSON.stringify({ port: 4333 }));
    fs.writeFileSync(path.join(pkgLegacy, 'overrides.json'), JSON.stringify({ demo: { services: [] } }));
    migrateLegacyDataFiles(pkgLegacy, pkgTarget);
    expect(JSON.parse(fs.readFileSync(path.join(pkgTarget, 'config.json'), 'utf-8'))).toEqual({
      port: 4333,
    });
    expect(JSON.parse(fs.readFileSync(path.join(pkgTarget, 'overrides.json'), 'utf-8'))).toEqual({
      demo: { services: [] },
    });

    // Does not overwrite existing target config.json
    fs.writeFileSync(path.join(pkgTarget, 'config.json'), JSON.stringify({ port: 4444 }));
    migrateLegacyDataFiles(pkgLegacy, pkgTarget);
    expect(JSON.parse(fs.readFileSync(path.join(pkgTarget, 'config.json'), 'utf-8'))).toEqual({
      port: 4444,
    });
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
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-tray-sync-'));
    tempDirs.push(dir);
    let callbackValue: boolean | undefined;

    const instance = await createRunRackApp({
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
