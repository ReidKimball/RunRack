import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findPythonExecutable } from '../src/discovery.js';
import { parseUnixPsMemoryMb } from '../src/processManager.js';
import {
  findMacAppBundle,
  findMacAppIcnsPath,
  parseMacInfoPlistIconFile,
} from '../src/systemActions.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('macOS parity helpers', () => {
  it('sums RSS memory across Unix process trees via ps output', () => {
    const samplePs = [
      '  100    1   20480',
      '  101  100   81920',
      '  102  101   40960',
      '  200    1   51200',
    ].join('\n');

    const result = parseUnixPsMemoryMb(samplePs, [100, 200]);
    // 20480 + 81920 + 40960 = 143360 KiB = 140 MB
    expect(result.get(100)).toBe(140);
    // 51200 KiB = 50 MB
    expect(result.get(200)).toBe(50);
  });

  it('parses CFBundleIconFile from Info.plist and locates .icns inside .app bundles', () => {
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
</dict>
</plist>`;
    expect(parseMacInfoPlistIconFile(plist)).toBe('AppIcon.icns');

    const appsDir = makeTempDir('dev-launcher-mac-apps-');
    const appBundle = path.join(appsDir, 'Cursor.app');
    const resources = path.join(appBundle, 'Contents', 'Resources');
    fs.mkdirSync(resources, { recursive: true });
    fs.writeFileSync(path.join(appBundle, 'Contents', 'Info.plist'), plist);
    const icnsPath = path.join(resources, 'AppIcon.icns');
    fs.writeFileSync(icnsPath, 'fake-icns');

    expect(findMacAppBundle(['Cursor.app'], [appsDir])).toBe(appBundle);
    expect(findMacAppIcnsPath(appBundle)).toBe(icnsPath);
  });

  it('detects Unix-style .venv/bin/python3 executables', () => {
    const projDir = makeTempDir('dev-launcher-unix-venv-');
    const binDir = path.join(projDir, '.venv', 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const py3 = path.join(binDir, 'python3');
    fs.writeFileSync(py3, '#!/bin/sh\n');

    expect(findPythonExecutable(projDir, projDir)).toBe(`"${py3}"`);
  });
});
