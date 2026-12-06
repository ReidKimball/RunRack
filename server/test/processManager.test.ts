import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProjectState, ServerEvent } from '../../shared/types.js';
import { detectUrlFromLine, ProcessManager } from '../src/processManager.js';

const tempDirs: string[] = [];
const managers: ProcessManager[] = [];

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function isPortListening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      resolve(false);
    });
  });
}

afterEach(async () => {
  while (managers.length > 0) {
    await managers.pop()!.shutdown();
  }
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('ProcessManager', () => {
  it('extracts normalized localhost URLs from common server logs', () => {
    expect(detectUrlFromLine('INFO: Uvicorn running on http://127.0.0.1:8000')).toEqual({
      port: 8000,
      url: 'http://localhost:8000',
    });
    expect(detectUrlFromLine('  ➜  Local:   http://localhost:5173/')).toEqual({
      port: 5173,
      url: 'http://localhost:5173',
    });
    expect(detectUrlFromLine('Server listening on port 4020')).toEqual({
      port: 4020,
      url: 'http://localhost:4020',
    });
  });

  it('spawns a real server, sniffs its port, captures logs, and cleanly kills the Windows process tree', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-launcher-proc-'));
    tempDirs.push(dir);
    const port = await getFreePort();

    const scriptPath = path.join(dir, 'mini-server.mjs');
    fs.writeFileSync(
      scriptPath,
      `import http from 'node:http';
const server = http.createServer((req, res) => {
  res.writeHead(200);
  res.end('ok');
});
server.listen(${port}, '127.0.0.1', () => {
  console.log('INFO: Mini server running on http://127.0.0.1:${port}');
});
`
    );

    const pm = new ProcessManager(
      { rootFolders: [dir], ignoredFolders: [], port: 4111, idePreset: 'vscode' },
      false
    );
    managers.push(pm);

    const project: ProjectState = {
      id: 'mini-app',
      name: 'mini-app',
      path: dir,
      displayPath: '~/mini-app',
      stackBadges: ['Node'],
      runningCount: 0,
      totalCount: 1,
      source: 'auto',
      services: [
        {
          id: 'api',
          name: 'api',
          framework: 'Node',
          command: `node "${scriptPath}"`,
          cwd: dir,
          status: 'stopped',
        },
      ],
    };

    pm.syncDiscoveredProjects([project]);

    const detectedPromise = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for detectedUrl')), 8000);
      pm.on('event', (evt: ServerEvent) => {
        if (evt.type === 'project-update' && evt.data.id === 'mini-app') {
          const svc = evt.data.services[0];
          if (svc.status === 'running' && svc.detectedPort === port) {
            clearTimeout(timer);
            resolve();
          }
        }
      });
    });

    await pm.startService('mini-app', 'api');
    await detectedPromise;

    expect(await isPortListening(port)).toBe(true);
    const logs = pm.getLogs('mini-app', 'api');
    expect(logs.some((l) => l.message.includes(`http://127.0.0.1:${port}`))).toBe(true);

    // Stop and verify the child tree is completely terminated and port is freed
    await pm.stopService('mini-app', 'api');
    await new Promise((r) => setTimeout(r, 300));

    expect(pm.getProject('mini-app')?.services[0].status).toBe('stopped');
    expect(await isPortListening(port)).toBe(false);
  });

  it('keeps running status and detectedUrl intact when syncDiscoveredProjects runs during startup before URL detection and telemetry polling', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-launcher-rescan-'));
    tempDirs.push(dir);
    const port = await getFreePort();

    const scriptPath = path.join(dir, 'delayed-vite.mjs');
    fs.writeFileSync(
      scriptPath,
      `setTimeout(() => {
  console.log('  VITE v6.4.6  ready in 476 ms');
  console.log('  ➜  Local:   http://localhost:${port}/');
}, 400);
setInterval(() => {}, 10000);
`
    );

    const makeDiscoveredProject = (): ProjectState => ({
      id: 'chew-food-coach',
      name: 'chew-food-coach',
      path: dir,
      displayPath: '~/chew-food-coach',
      stackBadges: ['Vite'],
      runningCount: 0,
      totalCount: 1,
      source: 'auto',
      services: [
        {
          id: 'vite',
          name: 'vite',
          framework: 'Vite',
          command: `node "${scriptPath}"`,
          cwd: dir,
          expectedPort: 5173,
          status: 'stopped',
        },
      ],
    });

    const pm = new ProcessManager(
      { rootFolders: [dir], ignoredFolders: [], port: 4111, idePreset: 'vscode' },
      false
    );
    managers.push(pm);

    pm.syncDiscoveredProjects([makeDiscoveredProject()]);

    const detectedPromise = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for Vite URL')), 8000);
      pm.on('event', (evt: ServerEvent) => {
        if (evt.type === 'project-update' && evt.data.id === 'chew-food-coach') {
          const svc = evt.data.services[0];
          if (svc.status === 'running' && svc.detectedPort === port) {
            clearTimeout(timer);
            resolve();
          }
        }
      });
    });

    await pm.startService('chew-food-coach', 'vite');
    expect(pm.getProject('chew-food-coach')?.services[0].status).toBe('starting');

    // Simulate watchRootFolders rescan firing while the service is still in 'starting'
    pm.syncDiscoveredProjects([makeDiscoveredProject()]);

    await detectedPromise;

    // Live project store & snapshot must reflect running + detectedUrl (not stale 'starting')
    const afterDetect = pm.getSnapshot().projects[0].services[0];
    expect(afterDetect.status).toBe('running');
    expect(afterDetect.detectedPort).toBe(port);
    expect(afterDetect.detectedUrl).toBe(`http://localhost:${port}`);

    // Simulate the 5s telemetry poll firing after startup — must NOT revert to 'starting'
    const updates: ProjectState[] = [];
    pm.on('event', (evt: ServerEvent) => {
      if (evt.type === 'project-update' && evt.data.id === 'chew-food-coach') {
        updates.push(evt.data);
      }
    });

    await (pm as unknown as { pollTelemetry: () => Promise<void> }).pollTelemetry();

    expect(updates.length).toBeGreaterThanOrEqual(1);
    const latest = updates[updates.length - 1].services[0];
    expect(latest.status).toBe('running');
    expect(latest.detectedPort).toBe(port);
    expect(latest.detectedUrl).toBe(`http://localhost:${port}`);

    // Subsequent rescan while running also preserves status and detectedUrl
    pm.syncDiscoveredProjects([makeDiscoveredProject()]);
    const afterSecondRescan = pm.getSnapshot().projects[0].services[0];
    expect(afterSecondRescan.status).toBe('running');
    expect(afterSecondRescan.detectedPort).toBe(port);
    expect(afterSecondRescan.detectedUrl).toBe(`http://localhost:${port}`);
  });

  it('promotes to running via promoteTimer and handles unexpected exit on live project state after a rescan', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-launcher-promote-'));
    tempDirs.push(dir);

    const scriptPath = path.join(dir, 'silent-then-crash.mjs');
    fs.writeFileSync(
      scriptPath,
      `setTimeout(() => {
  process.exit(1);
}, 2200);
`
    );

    const makeDiscoveredProject = (): ProjectState => ({
      id: 'worker-app',
      name: 'worker-app',
      path: dir,
      displayPath: '~/worker-app',
      stackBadges: ['Node'],
      runningCount: 0,
      totalCount: 1,
      source: 'auto',
      services: [
        {
          id: 'worker',
          name: 'worker',
          framework: 'Node',
          command: `node "${scriptPath}"`,
          cwd: dir,
          status: 'stopped',
        },
      ],
    });

    const pm = new ProcessManager(
      { rootFolders: [dir], ignoredFolders: [], port: 4111, idePreset: 'vscode' },
      false
    );
    managers.push(pm);

    pm.syncDiscoveredProjects([makeDiscoveredProject()]);

    const promotedPromise = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for promoteTimer')), 5000);
      pm.on('event', (evt: ServerEvent) => {
        if (evt.type === 'project-update' && evt.data.id === 'worker-app') {
          if (evt.data.services[0].status === 'running') {
            clearTimeout(timer);
            resolve();
          }
        }
      });
    });

    const exitedPromise = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for exit')), 6000);
      pm.on('event', (evt: ServerEvent) => {
        if (evt.type === 'project-update' && evt.data.id === 'worker-app') {
          if (evt.data.services[0].status === 'error') {
            clearTimeout(timer);
            resolve();
          }
        }
      });
    });

    await pm.startService('worker-app', 'worker');
    // Rescan while still 'starting'
    pm.syncDiscoveredProjects([makeDiscoveredProject()]);

    await promotedPromise;
    expect(pm.getSnapshot().projects[0].services[0].status).toBe('running');

    // Another rescan before unexpected crash
    pm.syncDiscoveredProjects([makeDiscoveredProject()]);

    await exitedPromise;
    const afterCrash = pm.getSnapshot().projects[0];
    expect(afterCrash.runningCount).toBe(0);
    expect(afterCrash.services[0].status).toBe('error');
    expect(afterCrash.services[0].pid).toBeUndefined();
    expect(afterCrash.services[0].lastExitCode).toBe(1);
  });
});
