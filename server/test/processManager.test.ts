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
});
