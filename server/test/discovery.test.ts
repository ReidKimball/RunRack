import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { discoverProjects } from '../src/discovery.js';

const tempDirs: string[] = [];

function makeTempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-disc-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('discoverProjects', () => {
  it('splits concurrently + dev:* scripts into individual controllable services', async () => {
    const root = makeTempRoot();
    const proj = path.join(root, 'financial-copilot');
    fs.mkdirSync(proj);
    fs.writeFileSync(
      path.join(proj, 'package.json'),
      JSON.stringify({
        name: 'financial-copilot',
        scripts: {
          dev: 'concurrently -k "npm:dev:server" "npm:dev:client"',
          'dev:server': 'tsx server/index.ts',
          'dev:client': 'vite',
        },
        dependencies: { express: '^5.0.0', react: '^19.0.0' },
        devDependencies: { concurrently: '^9.0.0', vite: '^6.0.0', tsx: '^4.0.0' },
      })
    );

    const found = await discoverProjects({
      rootFolders: [root],
      ignoredFolders: [],
      port: 4111,
      idePreset: 'vscode',
    });

    expect(found).toHaveLength(1);
    expect(found[0].name).toBe('financial-copilot');
    expect(found[0].services.map((s) => s.name)).toEqual(['server', 'client']);
    expect(found[0].services[0].command).toBe('npm run dev:server');
    expect(found[0].services[1].command).toBe('npm run dev:client');
    expect(found[0].stackBadges).toContain('Express');
    expect(found[0].stackBadges).toContain('Vite');
  });

  it('discovers split frontend/ and backend/ sub-projects automatically', async () => {
    const root = makeTempRoot();
    const proj = path.join(root, 'Bluesky-Dashboard');
    fs.mkdirSync(path.join(proj, 'frontend'), { recursive: true });
    fs.mkdirSync(path.join(proj, 'backend'), { recursive: true });

    fs.writeFileSync(
      path.join(proj, 'frontend', 'package.json'),
      JSON.stringify({
        scripts: { dev: 'next dev --turbopack' },
        dependencies: { next: '15.0.0', react: '19.0.0' },
      })
    );
    fs.writeFileSync(path.join(proj, 'backend', 'requirements.txt'), 'fastapi\nuvicorn\n');
    fs.writeFileSync(
      path.join(proj, 'backend', 'app.py'),
      'from fastapi import FastAPI\napp = FastAPI()\n'
    );

    const found = await discoverProjects({
      rootFolders: [root],
      ignoredFolders: [],
      port: 4111,
      idePreset: 'vscode',
    });

    expect(found).toHaveLength(1);
    expect(found[0].services.map((s) => s.name)).toEqual(['web', 'api']);
    expect(found[0].services[0].framework).toBe('Next.js');
    expect(found[0].services[1].framework).toBe('FastAPI');
  });

  it('respects runrack.json, legacy dev-launcher.json fallback, and mprocs.yaml precedence and skips ignored folders', async () => {
    const root = makeTempRoot();

    // Ignored folder
    const ignored = path.join(root, '_backups');
    fs.mkdirSync(ignored);
    fs.writeFileSync(
      path.join(ignored, 'package.json'),
      JSON.stringify({ scripts: { dev: 'vite' } })
    );

    // mprocs project
    const mp = path.join(root, 'alpha-mprocs');
    fs.mkdirSync(mp);
    fs.writeFileSync(
      path.join(mp, 'mprocs.yaml'),
      'procs:\n  web:\n    shell: "npm run dev"\n  worker:\n    shell: "python worker.py"\n'
    );

    // runrack.json project (takes precedence over legacy dev-launcher.json if both exist)
    const manifestProj = path.join(root, 'beta-manifest');
    fs.mkdirSync(manifestProj);
    fs.writeFileSync(
      path.join(manifestProj, 'runrack.json'),
      JSON.stringify({
        stackBadges: ['Custom'],
        services: [{ name: 'api', framework: 'Node', command: 'node index.js', expectedPort: 4040 }],
      })
    );
    fs.writeFileSync(
      path.join(manifestProj, 'dev-launcher.json'),
      JSON.stringify({
        stackBadges: ['Legacy'],
        services: [{ name: 'legacy-api', framework: 'Node', command: 'node legacy.js', expectedPort: 4041 }],
      })
    );

    // Legacy dev-launcher.json fallback project
    const legacyProj = path.join(root, 'gamma-legacy');
    fs.mkdirSync(legacyProj);
    fs.writeFileSync(
      path.join(legacyProj, 'dev-launcher.json'),
      JSON.stringify({
        stackBadges: ['Legacy'],
        services: [{ name: 'worker', framework: 'Python', command: 'python worker.py', expectedPort: 5050 }],
      })
    );

    const found = await discoverProjects({
      rootFolders: [root],
      ignoredFolders: ['_backups'],
      port: 4111,
      idePreset: 'vscode',
    });

    expect(found.map((p) => p.name)).toEqual(['alpha-mprocs', 'beta-manifest', 'gamma-legacy']);
    expect(found[0].source).toBe('mprocs');
    expect(found[0].services).toHaveLength(2);
    expect(found[1].source).toBe('manifest');
    expect(found[1].services[0].name).toBe('api');
    expect(found[1].services[0].expectedPort).toBe(4040);
    expect(found[2].source).toBe('manifest');
    expect(found[2].services[0].name).toBe('worker');
    expect(found[2].services[0].expectedPort).toBe(5050);
  });
});
