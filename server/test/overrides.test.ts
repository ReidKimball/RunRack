import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { discoverProjects } from '../src/discovery.js';
import {
  deleteProjectOverride,
  loadOverrides,
  saveProjectOverride,
} from '../src/overrides.js';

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

describe('in-app service overrides', () => {
  it('saves, merges into discovery without touching project repo, and resets cleanly', async () => {
    const root = makeTempDir('dev-launcher-ovr-root-');
    const dataDir = makeTempDir('dev-launcher-ovr-data-');
    const proj = path.join(root, 'my-app');
    fs.mkdirSync(proj);
    fs.writeFileSync(
      path.join(proj, 'package.json'),
      JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '^6.0.0' } })
    );

    const saved = saveProjectOverride(
      proj,
      [
        { name: 'web', framework: 'Vite', command: 'npm run dev -- --port 5180', expectedPort: 5180 },
        { name: 'worker', framework: 'Python', command: 'python worker.py' },
      ],
      dataDir
    );
    expect(saved).toHaveLength(2);

    // Project folder itself stays clean (no files written into user repo)
    expect(fs.readdirSync(proj)).toEqual(['package.json']);

    const discovered = await discoverProjects(
      { rootFolders: [root], ignoredFolders: [], port: 4111, idePreset: 'vscode' },
      loadOverrides(dataDir)
    );
    expect(discovered).toHaveLength(1);
    expect(discovered[0].source).toBe('override');
    expect(discovered[0].hasCustomOverrides).toBe(true);
    expect(discovered[0].services.map((s) => s.name)).toEqual(['web', 'worker']);
    expect(discovered[0].services[0].expectedPort).toBe(5180);

    // Resetting restores auto-detected single Vite service
    deleteProjectOverride(proj, dataDir);
    const reset = await discoverProjects(
      { rootFolders: [root], ignoredFolders: [], port: 4111, idePreset: 'vscode' },
      loadOverrides(dataDir)
    );
    expect(reset[0].source).toBe('auto');
    expect(reset[0].hasCustomOverrides).toBeUndefined();
    expect(reset[0].services).toHaveLength(1);
  });

  it('rejects empty service lists', () => {
    const dataDir = makeTempDir('dev-launcher-ovr-err-');
    expect(() => saveProjectOverride('C:\\fake\\proj', [], dataDir)).toThrow(
      /At least one valid service/
    );
  });
});
