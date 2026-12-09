import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProjectState, ServerEvent } from '../../shared/types.js';
import { loadSettings, normalizePortConflictPolicy, saveSettings } from '../src/config.js';
import {
  loadLearnedPorts,
  makeLearnedPortKey,
  resolveTargetPort,
  saveLearnedPort,
} from '../src/learnedPorts.js';
import { extractPortDriftFromLine, isPortOccupiedTcp } from '../src/portScanner.js';
import { ProcessManager } from '../src/processManager.js';

const tempDirs: string[] = [];
const managers: ProcessManager[] = [];
const rawServers: net.Server[] = [];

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

function waitForService(
  pm: ProcessManager,
  projectId: string,
  serviceId: string,
  predicate: (project: ProjectState) => boolean,
  timeoutMs = 8000
): Promise<ProjectState> {
  const current = pm.getProject(projectId);
  if (current && predicate(current)) return Promise.resolve(current);

  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for ${projectId}/${serviceId}`)),
      timeoutMs
    );
    const onEvent = (evt: ServerEvent) => {
      if (evt.type === 'project-update' && evt.data.id === projectId && predicate(evt.data)) {
        clearTimeout(timer);
        pm.off('event', onEvent);
        resolve(evt.data);
      }
    };
    pm.on('event', onEvent);
  });
}

afterEach(async () => {
  while (managers.length > 0) {
    await managers.pop()!.shutdown();
  }
  while (rawServers.length > 0) {
    const srv = rawServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Port conflict detection, drift recovery & learned ports', () => {
  it('parses framework port-shift log lines cleanly across Vite, Next.js, and generic tools', () => {
    expect(extractPortDriftFromLine('Port 5173 is in use, trying another one...')).toEqual({
      fromPort: 5173,
    });
    expect(extractPortDriftFromLine('⚠ Port 3000 is in use, trying 3001 instead.')).toEqual({
      fromPort: 3000,
      toPort: 3001,
    });
    expect(
      extractPortDriftFromLine(
        'Port 3000 is in use by process 1234, using available port 3001 instead.'
      )
    ).toEqual({
      fromPort: 3000,
      toPort: 3001,
    });
    expect(extractPortDriftFromLine('Port 4321 is busy, trying 4322')).toEqual({
      fromPort: 4321,
      toPort: 4322,
    });
    expect(extractPortDriftFromLine('  ➜  Local:   http://localhost:5173/')).toBeNull();
  });

  it('persists learned ports and enforces explicit > learned > inferred precedence', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-learned-'));
    tempDirs.push(dataDir);

    const projectPath = path.join(dataDir, 'financial-copilot');
    saveLearnedPort(projectPath, 'server', 8787, dataDir);
    saveLearnedPort(projectPath, 'client', 5179, dataDir);

    const loaded = loadLearnedPorts(dataDir);
    expect(loaded[makeLearnedPortKey(projectPath, 'server')]).toBe(8787);
    expect(loaded[makeLearnedPortKey(projectPath, 'client')]).toBe(5179);

    // Explicit override beats learned port
    expect(
      resolveTargetPort(
        { id: 'client', expectedPort: 5188, expectedPortSource: 'explicit' },
        projectPath,
        loaded
      )
    ).toEqual({ port: 5188, source: 'explicit' });

    // Learned port beats inferred framework default
    expect(
      resolveTargetPort(
        { id: 'client', expectedPort: 5173, expectedPortSource: 'inferred' },
        projectPath,
        loaded
      )
    ).toEqual({ port: 5179, source: 'learned' });

    // Falls back to inferred when not learned yet
    expect(
      resolveTargetPort(
        { id: 'web', expectedPort: 3000, expectedPortSource: 'inferred' },
        projectPath,
        loaded
      )
    ).toEqual({ port: 3000, source: 'inferred' });
  });

  it('persists portConflictPolicy in config.json with backwards-compatible default "ask"', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-cfg-'));
    tempDirs.push(dataDir);

    // Legacy config without portConflictPolicy
    fs.writeFileSync(
      path.join(dataDir, 'config.json'),
      JSON.stringify({ rootFolders: [dataDir], ignoredFolders: [], port: 4111, idePreset: 'vscode' }),
      'utf-8'
    );
    expect(loadSettings(dataDir).portConflictPolicy).toBe('ask');
    expect(normalizePortConflictPolicy('invalid-mode')).toBe('ask');

    const saved = saveSettings(
      {
        rootFolders: [dataDir],
        ignoredFolders: [],
        port: 4111,
        idePreset: 'vscode',
        portConflictPolicy: 'auto-stop',
      },
      dataDir
    );
    expect(saved.portConflictPolicy).toBe('auto-stop');
    expect(loadSettings(dataDir).portConflictPolicy).toBe('auto-stop');
  });

  it('probes loopback TCP port occupancy accurately', async () => {
    const port = await getFreePort();
    expect(await isPortOccupiedTcp(port)).toBe(false);

    const srv = net.createServer();
    rawServers.push(srv);
    await new Promise<void>((resolve) => srv.listen(port, '127.0.0.1', () => resolve()));

    expect(await isPortOccupiedTcp(port)).toBe(true);
  });

  it('detects pre-flight conflicts, tracks silent port drift, and reclaims the port by stopping the whole conflicting project', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-drift-'));
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-drift-data-'));
    tempDirs.push(dir, dataDir);

    const sharedPort = await getFreePort();
    const fallbackPort = await getFreePort();
    const extraPort = await getFreePort();

    // Script that listens on a fixed port
    const fixedServerScript = path.join(dir, 'fixed-server.mjs');
    fs.writeFileSync(
      fixedServerScript,
      `import http from 'node:http';
const port = Number(process.argv[2]);
const srv = http.createServer((_q, r) => r.end('ok'));
srv.listen(port, '127.0.0.1', () => {
  console.log('  ➜  Local:   http://localhost:' + port + '/');
});
`
    );

    // Vite-like script: tries preferred port, on EADDRINUSE prints drift message and binds fallbackPort
    const viteLikeScript = path.join(dir, 'vite-like.mjs');
    fs.writeFileSync(
      viteLikeScript,
      `import http from 'node:http';
const preferred = Number(process.argv[2]);
const fallback = Number(process.argv[3]);
const startOn = (port) => {
  const srv = http.createServer((_q, r) => r.end('ok'));
  srv.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && port === preferred) {
      console.log('Port ' + preferred + ' is in use, trying another one...');
      startOn(fallback);
    } else {
      process.exit(1);
    }
  });
  srv.listen(port, '127.0.0.1', () => {
    console.log('  ➜  Local:   http://localhost:' + port + '/');
  });
};
startOn(preferred);
`
    );

    const pm = new ProcessManager(
      {
        rootFolders: [dir],
        ignoredFolders: [],
        port: 4111,
        idePreset: 'vscode',
        portConflictPolicy: 'ask',
      },
      false,
      undefined,
      dataDir
    );
    managers.push(pm);

    const projectA: ProjectState = {
      id: 'ai-scd-guide',
      name: 'AI-SCD-Guide',
      path: path.join(dir, 'AI-SCD-Guide'),
      displayPath: '~/AI-SCD-Guide',
      stackBadges: ['Next', 'Vite'],
      runningCount: 0,
      totalCount: 2,
      source: 'auto',
      services: [
        {
          id: 'web',
          name: 'web',
          framework: 'Next.js',
          command: `node "${fixedServerScript}" ${extraPort}`,
          cwd: dir,
          expectedPort: extraPort,
          expectedPortSource: 'inferred',
          status: 'stopped',
        },
        {
          id: 'client',
          name: 'client',
          framework: 'Vite',
          command: `node "${fixedServerScript}" ${sharedPort}`,
          cwd: dir,
          expectedPort: sharedPort,
          expectedPortSource: 'inferred',
          status: 'stopped',
        },
      ],
    };

    const projectB: ProjectState = {
      id: 'financial-copilot',
      name: 'financial-copilot',
      path: path.join(dir, 'financial-copilot'),
      displayPath: '~/financial-copilot',
      stackBadges: ['Vite'],
      runningCount: 0,
      totalCount: 1,
      source: 'auto',
      services: [
        {
          id: 'client',
          name: 'client',
          framework: 'Vite',
          command: `node "${viteLikeScript}" ${sharedPort} ${fallbackPort}`,
          cwd: dir,
          expectedPort: sharedPort,
          expectedPortSource: 'inferred',
          status: 'stopped',
        },
      ],
    };

    pm.syncDiscoveredProjects([projectA, projectB]);

    // 1. Start AI-SCD-Guide cleanly on both ports
    await pm.startProject('ai-scd-guide');
    await waitForService(
      pm,
      'ai-scd-guide',
      'client',
      (p) =>
        p.services.every((s) => s.status === 'running') &&
        p.services.find((s) => s.id === 'client')?.detectedPort === sharedPort
    );

    // 2. Pre-flight check on financial-copilot (whole project & single service) detects AI-SCD-Guide
    const preflightProject = await pm.preflightCheck('financial-copilot');
    expect(preflightProject.conflicts).toHaveLength(1);
    expect(preflightProject.conflicts[0]).toMatchObject({
      port: sharedPort,
      targetServiceId: 'client',
      holder: {
        kind: 'managed',
        projectId: 'ai-scd-guide',
        projectName: 'AI-SCD-Guide',
        serviceId: 'client',
      },
    });

    const preflightSingle = await pm.preflightCheck('financial-copilot', 'client');
    expect(preflightSingle.conflicts).toHaveLength(1);

    // 3. Keep AI-SCD-Guide & start financial-copilot -> shifts to fallbackPort and attaches portDrift
    await pm.startProjectWithOptions('financial-copilot', 'allow-shift');
    const driftedProject = await waitForService(
      pm,
      'financial-copilot',
      'client',
      (p) =>
        p.services[0].status === 'running' &&
        p.services[0].detectedPort === fallbackPort &&
        Boolean(p.services[0].portDrift)
    );

    expect(driftedProject.services[0].portDrift).toMatchObject({
      expectedPort: sharedPort,
      actualPort: fallbackPort,
      holderProjectId: 'ai-scd-guide',
      holderProjectName: 'AI-SCD-Guide',
    });

    // 4. Reclaim port -> stops WHOLE AI-SCD-Guide project (both web + client) and binds financial-copilot on sharedPort
    const reclaimed = await pm.reclaimServicePort('financial-copilot', 'client');
    expect(reclaimed.stoppedProjectName).toBe('AI-SCD-Guide');

    const cleanProjectB = await waitForService(
      pm,
      'financial-copilot',
      'client',
      (p) =>
        p.services[0].status === 'running' &&
        p.services[0].detectedPort === sharedPort &&
        !p.services[0].portDrift
    );
    expect(cleanProjectB.services[0].portDrift).toBeUndefined();

    // Whole AI-SCD-Guide project must be stopped
    const projectAAfter = pm.getProject('ai-scd-guide')!;
    expect(projectAAfter.runningCount).toBe(0);
    expect(projectAAfter.services.every((s) => s.status === 'stopped')).toBe(true);
  });

  it('does not trigger false port drift on custom-port configs when inferred default port is free, and learns the real port', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-custom-port-'));
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-custom-data-'));
    tempDirs.push(dir, dataDir);

    const unusedDefaultPort = await getFreePort();
    const customConfiguredPort = await getFreePort();

    const customScript = path.join(dir, 'custom-vite.mjs');
    fs.writeFileSync(
      customScript,
      `import http from 'node:http';
const srv = http.createServer((_q, r) => r.end('ok'));
srv.listen(${customConfiguredPort}, '127.0.0.1', () => {
  console.log('  ➜  Local:   http://localhost:${customConfiguredPort}/');
});
`
    );

    const pm = new ProcessManager(
      { rootFolders: [dir], ignoredFolders: [], port: 4111, idePreset: 'vscode' },
      false,
      undefined,
      dataDir
    );
    managers.push(pm);

    pm.syncDiscoveredProjects([
      {
        id: 'custom-vite-app',
        name: 'custom-vite-app',
        path: dir,
        displayPath: '~/custom-vite-app',
        stackBadges: ['Vite'],
        runningCount: 0,
        totalCount: 1,
        source: 'auto',
        services: [
          {
            id: 'vite',
            name: 'vite',
            framework: 'Vite',
            command: `node "${customScript}"`,
            cwd: dir,
            expectedPort: unusedDefaultPort,
            expectedPortSource: 'inferred',
            status: 'stopped',
          },
        ],
      },
    ]);

    await pm.startService('custom-vite-app', 'vite');
    await waitForService(
      pm,
      'custom-vite-app',
      'vite',
      (p) =>
        p.services[0].status === 'running' &&
        p.services[0].detectedPort === customConfiguredPort &&
        p.services[0].expectedPortSource === 'learned'
    );

    const svc = pm.getProject('custom-vite-app')!.services[0];
    expect(svc.portDrift).toBeUndefined();
    expect(svc.expectedPort).toBe(customConfiguredPort);
    expect(loadLearnedPorts(dataDir)[makeLearnedPortKey(dir, 'vite')]).toBe(customConfiguredPort);
  });

  it('auto-stops conflicting managed projects under auto-stop policy without killing unmanaged external listeners', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-autostop-'));
    tempDirs.push(dir);

    const managedPort = await getFreePort();
    const externalPort = await getFreePort();

    const fixedScript = path.join(dir, 'srv.mjs');
    fs.writeFileSync(
      fixedScript,
      `import http from 'node:http';
const port = Number(process.argv[2]);
const srv = http.createServer((_q, r) => r.end('ok'));
srv.listen(port, '127.0.0.1', () => {
  console.log('Listening on http://localhost:' + port);
});
`
    );

    const pm = new ProcessManager(
      {
        rootFolders: [dir],
        ignoredFolders: [],
        port: 4111,
        idePreset: 'vscode',
        portConflictPolicy: 'auto-stop',
      },
      false
    );
    managers.push(pm);

    pm.syncDiscoveredProjects([
      {
        id: 'proj-a',
        name: 'Project A',
        path: path.join(dir, 'a'),
        displayPath: '~/a',
        stackBadges: ['Node'],
        runningCount: 0,
        totalCount: 1,
        source: 'auto',
        services: [
          {
            id: 'api',
            name: 'api',
            command: `node "${fixedScript}" ${managedPort}`,
            cwd: dir,
            expectedPort: managedPort,
            expectedPortSource: 'explicit',
            status: 'stopped',
          },
        ],
      },
      {
        id: 'proj-b',
        name: 'Project B',
        path: path.join(dir, 'b'),
        displayPath: '~/b',
        stackBadges: ['Node'],
        runningCount: 0,
        totalCount: 1,
        source: 'auto',
        services: [
          {
            id: 'api',
            name: 'api',
            command: `node "${fixedScript}" ${managedPort}`,
            cwd: dir,
            expectedPort: managedPort,
            expectedPortSource: 'explicit',
            status: 'stopped',
          },
        ],
      },
      {
        id: 'proj-ext',
        name: 'Project External',
        path: path.join(dir, 'ext'),
        displayPath: '~/ext',
        stackBadges: ['Node'],
        runningCount: 0,
        totalCount: 1,
        source: 'auto',
        services: [
          {
            id: 'api',
            name: 'api',
            command: `node "${fixedScript}" ${externalPort}`,
            cwd: dir,
            expectedPort: externalPort,
            expectedPortSource: 'explicit',
            status: 'stopped',
          },
        ],
      },
    ]);

    // Managed conflict auto-stops Project A
    await pm.startProject('proj-a');
    await waitForService(pm, 'proj-a', 'api', (p) => p.services[0].detectedPort === managedPort);

    const res = await pm.startProjectWithOptions('proj-b');
    expect(res.stoppedProjects).toEqual([{ id: 'proj-a', name: 'Project A' }]);
    expect(pm.getProject('proj-a')?.runningCount).toBe(0);
    await waitForService(pm, 'proj-b', 'api', (p) => p.services[0].detectedPort === managedPort);

    // External listener is detected by preflight as external (not auto-killed)
    const extSrv = net.createServer();
    rawServers.push(extSrv);
    await new Promise<void>((resolve) => extSrv.listen(externalPort, '127.0.0.1', () => resolve()));

    const extPreflight = await pm.preflightCheck('proj-ext');
    expect(extPreflight.conflicts).toHaveLength(1);
    expect(extPreflight.conflicts[0].holder.kind).toBe('external');
  });

  it('clears portDrift holder metadata when the conflicting project is stopped manually', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-holder-refresh-'));
    tempDirs.push(dir);

    const sharedPort = await getFreePort();
    const fallbackPort = await getFreePort();

    const fixedScript = path.join(dir, 'fixed.mjs');
    fs.writeFileSync(
      fixedScript,
      `import http from 'node:http';
const port = Number(process.argv[2]);
http.createServer((_q, r) => r.end('ok')).listen(port, '127.0.0.1', () => {
  console.log('Local: http://localhost:' + port);
});
`
    );

    const viteScript = path.join(dir, 'vite-shift.mjs');
    fs.writeFileSync(
      viteScript,
      `import http from 'node:http';
const preferred = Number(process.argv[2]);
const fallback = Number(process.argv[3]);
const startOn = (port) => {
  const srv = http.createServer((_q, r) => r.end('ok'));
  srv.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && port === preferred) {
      console.log('Port ' + preferred + ' is in use, trying another one...');
      startOn(fallback);
    } else process.exit(1);
  });
  srv.listen(port, '127.0.0.1', () => console.log('Local: http://localhost:' + port));
};
startOn(preferred);
`
    );

    const pm = new ProcessManager(
      { rootFolders: [dir], ignoredFolders: [], port: 4111, idePreset: 'vscode' },
      false
    );
    managers.push(pm);

    pm.syncDiscoveredProjects([
      {
        id: 'holder-proj',
        name: 'Holder Project',
        path: path.join(dir, 'holder'),
        displayPath: '~/holder',
        stackBadges: ['Vite'],
        runningCount: 0,
        totalCount: 1,
        source: 'auto',
        services: [
          {
            id: 'client',
            name: 'client',
            command: `node "${fixedScript}" ${sharedPort}`,
            cwd: dir,
            expectedPort: sharedPort,
            expectedPortSource: 'inferred',
            status: 'stopped',
          },
        ],
      },
      {
        id: 'drifted-proj',
        name: 'Drifted Project',
        path: path.join(dir, 'drifted'),
        displayPath: '~/drifted',
        stackBadges: ['Vite'],
        runningCount: 0,
        totalCount: 1,
        source: 'auto',
        services: [
          {
            id: 'client',
            name: 'client',
            command: `node "${viteScript}" ${sharedPort} ${fallbackPort}`,
            cwd: dir,
            expectedPort: sharedPort,
            expectedPortSource: 'inferred',
            status: 'stopped',
          },
        ],
      },
    ]);

    await pm.startProject('holder-proj');
    await waitForService(pm, 'holder-proj', 'client', (p) => p.services[0].detectedPort === sharedPort);

    await pm.startProjectWithOptions('drifted-proj', 'allow-shift');
    const drifted = await waitForService(
      pm,
      'drifted-proj',
      'client',
      (p) => p.services[0].detectedPort === fallbackPort && Boolean(p.services[0].portDrift)
    );
    expect(drifted.services[0].portDrift?.holderProjectName).toBe('Holder Project');

    // Manually stop Holder Project -> Drifted Project should keep portDrift (still on fallbackPort)
    // but clear holderProjectName so the UI switches to "Restart on :<sharedPort>"
    await pm.stopProject('holder-proj');
    const afterStop = pm.getProject('drifted-proj')!.services[0].portDrift;
    expect(afterStop).toEqual({
      expectedPort: sharedPort,
      actualPort: fallbackPort,
    });
  });
});
