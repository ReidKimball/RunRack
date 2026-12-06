import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProjectState } from '../../shared/types.js';
import { detectMissingDependency } from '../src/dependencyDetector.js';
import { ProcessManager } from '../src/processManager.js';
import { resolveTerminalLaunch } from '../src/systemActions.js';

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

afterEach(async () => {
  while (managers.length > 0) {
    await managers.pop()!.shutdown();
  }
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('detectMissingDependency (cross-ecosystem & cross-platform)', () => {
  it('detects missing Node dependencies and selects npm/pnpm/yarn/bun from lockfiles', () => {
    const npmFiles = new Set(['/repo/package.json']);
    const npmDep = detectMissingDependency({
      outputLines: ['sh: vite: command not found'],
      exitCode: 127,
      command: 'npm run dev',
      serviceCwd: '/repo',
      projectRoot: '/repo',
      platform: 'darwin',
      existsSync: (p) => npmFiles.has(p),
    });
    expect(npmDep).toMatchObject({
      ecosystem: 'node',
      missingItem: 'vite',
      installCommand: 'npm install',
      packageManagerLabel: 'npm',
      installCwd: '/repo',
    });

    const pnpmFiles = new Set(['/mono/web/package.json', '/mono/pnpm-lock.yaml']);
    const pnpmDep = detectMissingDependency({
      outputLines: ["Error: Cannot find module 'next'"],
      exitCode: 1,
      command: 'pnpm dev',
      serviceCwd: '/mono/web',
      projectRoot: '/mono',
      platform: 'darwin',
      existsSync: (p) => pnpmFiles.has(p),
    });
    expect(pnpmDep).toMatchObject({
      ecosystem: 'node',
      missingItem: 'next',
      installCommand: 'pnpm install',
      packageManagerLabel: 'pnpm',
      installCwd: '/mono',
    });

    const bunFiles = new Set(['C:\\proj\\package.json', 'C:\\proj\\bun.lock']);
    const bunDep = detectMissingDependency({
      outputLines: ["'vite' is not recognized as an internal or external command"],
      exitCode: 1,
      command: 'bun run dev',
      serviceCwd: 'C:\\proj',
      projectRoot: 'C:\\proj',
      platform: 'win32',
      existsSync: (p) => bunFiles.has(p),
    });
    expect(bunDep).toMatchObject({
      ecosystem: 'node',
      missingItem: 'vite',
      installCommand: 'bun install',
      packageManagerLabel: 'bun',
    });
  });

  it('does not misclassify missing global runtimes or relative local imports as missing packages', () => {
    const files = new Set(['/repo/package.json']);
    expect(
      detectMissingDependency({
        outputLines: ['/bin/sh: npm: command not found'],
        exitCode: 127,
        command: 'npm run dev',
        serviceCwd: '/repo',
        projectRoot: '/repo',
        platform: 'darwin',
        existsSync: (p) => files.has(p),
      })
    ).toBeNull();

    expect(
      detectMissingDependency({
        outputLines: ["Error: Cannot find module './local-helper'"],
        exitCode: 1,
        command: 'npm run dev',
        serviceCwd: '/repo',
        projectRoot: '/repo',
        platform: 'darwin',
        existsSync: (p) => files.has(p),
      })
    ).toBeNull();
  });

  it('detects Vite multi-line unresolved dependency blocks even while the server is still running', () => {
    const files = new Set(['C:\\proj\\package.json']);
    const dep = detectMissingDependency({
      outputLines: [
        'Error: The following dependencies are imported but could not be resolved:',
        '  @mediapipe/tasks-vision (imported by C:/Users/Reid/Documents/Programming/chew-food-coach/src/main.js)',
        'Are they installed?',
      ],
      exitCode: null,
      command: 'npm run dev',
      serviceCwd: 'C:\\proj',
      projectRoot: 'C:\\proj',
      platform: 'win32',
      existsSync: (p) => files.has(p),
    });
    expect(dep).toMatchObject({
      ecosystem: 'node',
      missingItem: '@mediapipe/tasks-vision',
      installCommand: 'npm install',
      packageManagerLabel: 'npm',
    });
  });

  it('detects cross-OS Node native binary mismatches (e.g., Windows->Mac copied node_modules)', () => {
    const files = new Set(['/repo/package.json', '/repo/node_modules']);
    const dep = detectMissingDependency({
      outputLines: ['Error: Cannot find module @rollup/rollup-darwin-arm64. Cannot find native binding.'],
      exitCode: 1,
      command: 'npm run dev',
      serviceCwd: '/repo',
      projectRoot: '/repo',
      platform: 'darwin',
      existsSync: (p) => files.has(p),
    });
    expect(dep).toMatchObject({
      ecosystem: 'node',
      missingItem: 'native binaries',
      installCommand: 'npm install',
    });
  });

  it('detects Python dependencies for uv, poetry, and pip with OS-appropriate .venv commands', () => {
    const uvFiles = new Set(['/py/uv.lock', '/py/pyproject.toml']);
    expect(
      detectMissingDependency({
        outputLines: ["ModuleNotFoundError: No module named 'fastapi'"],
        exitCode: 1,
        command: 'uv run uvicorn main:app',
        serviceCwd: '/py',
        projectRoot: '/py',
        platform: 'darwin',
        existsSync: (p) => uvFiles.has(p),
      })
    ).toMatchObject({
      ecosystem: 'python',
      missingItem: 'fastapi',
      installCommand: 'uv sync',
      packageManagerLabel: 'uv',
    });

    const winReqNoVenv = new Set(['C:\\api\\requirements.txt']);
    expect(
      detectMissingDependency({
        outputLines: ['No module named uvicorn'],
        exitCode: 1,
        command: 'python -m uvicorn app:app',
        serviceCwd: 'C:\\api',
        projectRoot: 'C:\\api',
        platform: 'win32',
        existsSync: (p) => winReqNoVenv.has(p),
      })
    ).toMatchObject({
      ecosystem: 'python',
      missingItem: 'uvicorn',
      installCommand: 'python -m venv .venv && .venv\\Scripts\\pip.exe install -r requirements.txt',
    });

    const macReqWithVenv = new Set(['/api/requirements.txt', '/api/.venv/bin/pip']);
    expect(
      detectMissingDependency({
        outputLines: ["ModuleNotFoundError: No module named 'pydantic'"],
        exitCode: 1,
        command: '".venv/bin/python3" -m uvicorn app:app',
        serviceCwd: '/api',
        projectRoot: '/api',
        platform: 'darwin',
        existsSync: (p) => macReqWithVenv.has(p),
      })
    ).toMatchObject({
      ecosystem: 'python',
      missingItem: 'pydantic',
      installCommand: '"/api/.venv/bin/pip" install -r requirements.txt',
    });
  });

  it('detects Ruby, PHP, and Go missing dependencies', () => {
    expect(
      detectMissingDependency({
        outputLines: ['Could not find rails-7.1 in locally installed gems'],
        exitCode: 1,
        command: 'bundle exec rails s',
        serviceCwd: '/rails',
        projectRoot: '/rails',
        platform: 'darwin',
        existsSync: (p) => p === '/rails/Gemfile',
      })
    ).toMatchObject({ ecosystem: 'ruby', installCommand: 'bundle install' });

    expect(
      detectMissingDependency({
        outputLines: ['Fatal error: Failed opening required vendor/autoload.php'],
        exitCode: 1,
        command: 'php artisan serve',
        serviceCwd: '/php',
        projectRoot: '/php',
        platform: 'linux',
        existsSync: (p) => p === '/php/composer.json',
      })
    ).toMatchObject({ ecosystem: 'php', installCommand: 'composer install' });

    expect(
      detectMissingDependency({
        outputLines: ['missing go.sum entry for module providing package github.com/gin-gonic/gin'],
        exitCode: 1,
        command: 'go run .',
        serviceCwd: '/goapp',
        projectRoot: '/goapp',
        platform: 'linux',
        existsSync: (p) => p === '/goapp/go.mod',
      })
    ).toMatchObject({ ecosystem: 'go', installCommand: 'go mod tidy && go mod download' });
  });
});

describe('resolveTerminalLaunch (cross-platform)', () => {
  it('resolves Windows Terminal via cmd /c start when present and falls back to PowerShell on win32', () => {
    const wtPath = 'C:\\Users\\Reid\\AppData\\Local\\Microsoft\\WindowsApps\\wt.exe';
    const wtSpec = resolveTerminalLaunch(
      'C:\\Users\\Reid\\Projects\\demo',
      'win32',
      { LOCALAPPDATA: 'C:\\Users\\Reid\\AppData\\Local' },
      (p) => p === wtPath
    );
    expect(wtSpec).toEqual({
      label: 'Windows Terminal',
      command: 'cmd.exe',
      args: ['/c', 'start', '', 'wt.exe', '-d', 'C:\\Users\\Reid\\Projects\\demo'],
      cwd: 'C:\\Users\\Reid\\Projects\\demo',
      windowsHide: true,
    });

    const pwshPath = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe';
    const pwshSpec = resolveTerminalLaunch(
      'C:\\Users\\Reid\\Projects\\demo',
      'win32',
      { LOCALAPPDATA: 'C:\\Users\\Reid\\AppData\\Local', ProgramFiles: 'C:\\Program Files' },
      (p) => p === pwshPath
    );
    expect(pwshSpec.label).toBe('PowerShell 7');
    expect(pwshSpec.args).toContain(pwshPath);

    const psSpec = resolveTerminalLaunch(
      "C:\\Users\\Reid\\O'Connor\\demo",
      'win32',
      { LOCALAPPDATA: 'C:\\Users\\Reid\\AppData\\Local' },
      () => false
    );
    expect(psSpec.label).toBe('PowerShell');
    expect(psSpec.command).toBe('cmd.exe');
    expect(psSpec.args.join(' ')).toContain('powershell.exe');
    expect(psSpec.args.join(' ')).toContain("O''Connor");
  });

  it('resolves native Terminal.app on macOS and installed terminal on Linux', () => {
    expect(resolveTerminalLaunch('/Users/reid/demo', 'darwin')).toEqual({
      label: 'Terminal',
      command: 'open',
      args: ['-a', 'Terminal', '/Users/reid/demo'],
    });

    const linuxSpec = resolveTerminalLaunch(
      '/home/reid/demo',
      'linux',
      { PATH: '/usr/bin:/bin' },
      (p) => p === '/usr/bin/gnome-terminal'
    );
    expect(linuxSpec).toEqual({
      label: 'GNOME Terminal',
      command: '/usr/bin/gnome-terminal',
      args: ['--working-directory', '/home/reid/demo'],
      cwd: '/home/reid/demo',
    });
  });
});

describe('ProcessManager.installDependenciesAndRetry', () => {
  it('runs the detected install command, waits for exit 0, and automatically restarts the server', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-launcher-dep-'));
    tempDirs.push(dir);
    const port = await getFreePort();

    // Minimal package.json so Node ecosystem is recognized
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo' }));
    const serverScript = path.join(dir, 'app.mjs');
    const markerFile = path.join(dir, '.deps-installed');

    // Fails with missing module until `.deps-installed` exists, then listens on `port`
    fs.writeFileSync(
      serverScript,
      `import fs from 'node:fs';
import http from 'node:http';
if (!fs.existsSync(${JSON.stringify(markerFile)})) {
  console.error("Error: Cannot find module 'fake-dep'");
  process.exit(1);
}
const srv = http.createServer((_req, res) => res.end('ok'));
srv.listen(${port}, '127.0.0.1', () => {
  console.log('Local: http://localhost:${port}/');
});
`
    );

    const pm = new ProcessManager(
      { rootFolders: [dir], ignoredFolders: [], port: 4111, idePreset: 'vscode' },
      false
    );
    managers.push(pm);

    const project: ProjectState = {
      id: 'dep-demo',
      name: 'dep-demo',
      path: dir,
      displayPath: '~/dep-demo',
      stackBadges: ['Node'],
      runningCount: 0,
      totalCount: 1,
      source: 'auto',
      services: [
        {
          id: 'web',
          name: 'web',
          framework: 'Node',
          command: `"${process.execPath}" "${serverScript}"`,
          cwd: dir,
          expectedPort: port,
          status: 'stopped',
        },
      ],
    };

    pm.syncDiscoveredProjects([project]);
    await pm.startService('dep-demo', 'web');

    // Wait for initial failure and missingDependency detection
    const waitUntil = async (predicate: () => boolean, timeoutMs = 8000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (predicate()) return;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error('Timed out waiting for expected service state');
    };

    await waitUntil(() => {
      const svc = pm.getProject('dep-demo')?.services[0];
      return svc?.status === 'error' && Boolean(svc.missingDependency);
    });

    const failedSvc = pm.getProject('dep-demo')!.services[0];
    expect(failedSvc.missingDependency?.ecosystem).toBe('node');
    expect(failedSvc.missingDependency?.missingItem).toBe('fake-dep');

    // Swap installCommand to a fast local node script that creates `.deps-installed`
    const installScript = path.join(dir, 'install.mjs');
    fs.writeFileSync(
      installScript,
      `import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(markerFile)}, 'ok');
console.log('Installed fake-dep');
`
    );
    failedSvc.missingDependency!.installCommand = `"${process.execPath}" "${installScript}"`;

    await pm.installDependenciesAndRetry('dep-demo', 'web');

    // Wait for install to complete AND auto-retry to boot the server to running + detectedUrl
    await waitUntil(() => {
      const svc = pm.getProject('dep-demo')?.services[0];
      return (
        svc?.status === 'running' &&
        !svc.installingDependencies &&
        svc.detectedUrl === `http://localhost:${port}`
      );
    });

    const logs = pm.getLogs('dep-demo', 'web').map((l) => l.message).join('\n');
    expect(logs).toContain('Installing dependencies:');
    expect(logs).toContain('Installed fake-dep');
    expect(logs).toContain('Dependencies installed successfully. Retrying web...');

    await pm.stopService('dep-demo', 'web');
  });
});
