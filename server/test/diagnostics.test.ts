import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import type { DiagnosticsResponse, SnapshotPayload } from '../../shared/types.js';
import {
  buildGitHubBugUrl,
  buildGitHubFeatureUrl,
  buildTallyFeedbackUrl,
  platformToGitHubOsOption,
  truncateAtWordBoundary,
} from '../../shared/feedbackLinks.js';
import {
  AppLogger,
  buildDiagnosticsReport,
  formatDiagnosticsMarkdown,
  readAppVersion,
  scrubSensitiveText,
} from '../src/diagnostics.js';
import { createRunRackApp, type AppInstance } from '../src/index.js';

const tempDirs: string[] = [];
const activeApps: Array<{ instance: AppInstance; server: http.Server }> = [];

afterEach(async () => {
  while (activeApps.length > 0) {
    const entry = activeApps.pop()!;
    await new Promise<void>((resolve) => entry.server.close(() => resolve()));
    await entry.instance.close();
  }
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('scrubSensitiveText', () => {
  it('replaces Windows, macOS, and Linux home directory paths with ~', () => {
    expect(
      scrubSensitiveText('Error reading C:\\Users\\Alice\\Documents\\Programming\\my-app\\package.json', {
        homeDir: 'C:\\Users\\Alice',
      })
    ).toBe('Error reading ~\\Documents\\Programming\\my-app\\package.json');

    expect(
      scrubSensitiveText('Spawn failed at c:/Users/Alice/.t3/bin/t3.cmd and D:\\Users\\Bob\\repo', {
        homeDir: 'C:\\Users\\Alice',
      })
    ).toBe('Spawn failed at ~/.t3/bin/t3.cmd and ~\\repo');

    expect(
      scrubSensitiveText('Missing venv in /Users/alice/Projects/fastapi-app/.venv/bin/python3', {
        homeDir: '/Users/alice',
      })
    ).toBe('Missing venv in ~/Projects/fastapi-app/.venv/bin/python3');

    expect(
      scrubSensitiveText('Permission denied: /home/devuser/code/service/start.sh', {
        homeDir: '/home/devuser',
      })
    ).toBe('Permission denied: ~/code/service/start.sh');
  });

  it('redacts env assignments, Bearer tokens, standalone API tokens, and URL credentials', () => {
    const raw = [
      'OPENAI_API_KEY=sk-proj-1234567890abcdefghijklmnop',
      'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.secret',
      'token ghp_1234567890abcdefghijklmnop leaked',
      'DATABASE_URL=postgres://admin:supersecret@localhost:5432/mydb',
      'https://user:my_pass123@example.com/hook',
    ].join(' | ');

    const scrubbed = scrubSensitiveText(raw, { homeDir: 'C:\\Users\\Alice' });
    expect(scrubbed).not.toContain('sk-proj-1234567890');
    expect(scrubbed).not.toContain('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9');
    expect(scrubbed).not.toContain('ghp_1234567890');
    expect(scrubbed).not.toContain('supersecret');
    expect(scrubbed).not.toContain('my_pass123');
    expect(scrubbed).toContain('OPENAI_API_KEY=[REDACTED]');
    expect(scrubbed).toContain('Bearer [REDACTED]');
    expect(scrubbed).toContain('https://[REDACTED]@example.com/hook');
  });
});

describe('AppLogger', () => {
  it('writes scrubbed lines and rotates app.log to app.log.1 when maxBytes is exceeded', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-log-'));
    tempDirs.push(dataDir);

    const logger = new AppLogger({
      dataDir,
      maxBytes: 220,
      homeDir: 'C:\\Users\\TestDev',
    });

    logger.info('startup', 'Booting from C:\\Users\\TestDev\\Documents\\app');
    logger.warn('ports', 'Port 5173 conflict with API_SECRET=topsecretvalue123');
    logger.error('process', 'Service web crashed\nwith multiline stack at C:\\Users\\TestDev\\web');
    logger.error('deps', 'Install failed with token ghp_abcdefghijklmnopqrstuvwxyz1234');

    const mainLog = path.join(dataDir, 'app.log');
    const backupLog = path.join(dataDir, 'app.log.1');
    expect(fs.existsSync(mainLog)).toBe(true);
    expect(fs.existsSync(backupLog)).toBe(true);

    const recent = logger.readRecentLines(10);
    expect(recent.length).toBe(4);
    const joined = recent.join('\n');
    expect(joined).toContain('~\\Documents\\app');
    expect(joined).toContain('API_SECRET=[REDACTED]');
    expect(joined).toContain('Service web crashed | with multiline stack at ~\\web');
    expect(joined).not.toContain('TestDev');
    expect(joined).not.toContain('topsecretvalue123');
    expect(joined).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz1234');
  });
});

describe('Diagnostics report & GET /api/diagnostics', () => {
  it('reads the current app version from package.json ("name": "runrack")', () => {
    expect(readAppVersion()).toBe('2.0.0');
  });

  it('formats a clean Markdown diagnostics summary with zero raw home paths', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-diag-unit-'));
    tempDirs.push(dataDir);
    const homeDir = path.dirname(dataDir);
    const logger = new AppLogger({ dataDir, homeDir });
    logger.warn('discovery', `Missing folder under ${homeDir}${path.sep}Projects`);

    const fakeSnapshot: SnapshotPayload = {
      projects: [],
      settings: {
        rootFolders: [`${homeDir}${path.sep}Projects`],
        ignoredFolders: [],
        port: 4111,
        idePreset: 't3code',
        launchAtLogin: false,
      },
      availableIdes: [
        { id: 'vscode', label: 'VS Code', installed: true, resolvedPath: `${homeDir}/vscode` },
        { id: 't3code', label: 'T3 Code', installed: true, resolvedPath: `${homeDir}/.t3/bin/t3` },
        { id: 'cursor', label: 'Cursor', installed: false },
        { id: 'custom', label: 'Custom IDE', installed: true },
      ],
      totalRunningProjects: 0,
      totalRunningServices: 0,
      totalMemoryMb: 0,
    };

    const report = buildDiagnosticsReport({
      snapshot: fakeSnapshot,
      dataDir,
      runtimeMode: 'electron-packaged',
      logger,
      platform: 'darwin',
      arch: 'arm64',
      osRelease: '24.2.0',
      nodeVersion: 'v22.15.0',
      homeDir,
      appVersion: '2.0.0',
    });

    expect(report.detectedIdes).toEqual(['VS Code', 'T3 Code']);
    expect(report.runtimeMode).toBe('electron-packaged');
    expect(report.logFilePath.startsWith('~')).toBe(true);

    const md = formatDiagnosticsMarkdown(report);
    expect(md).toContain('- **App Version:** 2.0.0');
    expect(md).toContain('- **OS:** darwin (arm64)');
    expect(md).toContain('- **Runtime:** electron-packaged (Node v22.15.0)');
    expect(md).toContain('- **Detected IDEs:** VS Code, T3 Code');
    expect(md).not.toContain(homeDir);
  });

  it('serves GET /api/diagnostics from createRunRackApp with scrubbed paths and startup log', async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-roots-'));
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runrack-api-data-'));
    tempDirs.push(rootDir, dataDir);

    fs.writeFileSync(
      path.join(dataDir, 'config.json'),
      JSON.stringify({ rootFolders: [rootDir], ignoredFolders: [], port: 4111, idePreset: 'vscode' }),
      'utf-8'
    );

    const instance = await createRunRackApp({
      dataDir,
      enableWatcher: false,
      enableTelemetryPoll: false,
      runtimeMode: 'electron-dev',
    });

    const server = await new Promise<http.Server>((resolve) => {
      const srv = instance.app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    activeApps.push({ instance, server });

    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    const res = await fetch(`http://127.0.0.1:${port}/api/diagnostics`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as DiagnosticsResponse;

    expect(body.report.appVersion).toBe('2.0.0');
    expect(body.report.runtimeMode).toBe('electron-dev');
    expect(body.report.recentErrors.some((line) => line.includes('[startup] Starting RunRack v2.0.0'))).toBe(true);
    expect(body.markdown).toContain('### Environment');
    expect(body.markdown).toContain('### Recent Internal Log (app.log)');
    expect(body.markdown).not.toContain(os.homedir());
  });
});

describe('Feedback & GitHub Issue Form URL builders', () => {
  it('maps platforms cleanly and builds Tally URLs only when configured', () => {
    expect(platformToGitHubOsOption('win32')).toBe('Windows');
    expect(platformToGitHubOsOption('darwin')).toBe('macOS');
    expect(platformToGitHubOsOption('linux')).toBe('Linux');
    expect(platformToGitHubOsOption('freebsd')).toBe('Other');

    expect(
      buildTallyFeedbackUrl({
        baseUrl: '',
        appVersion: '2.0.0',
        platform: 'win32',
        arch: 'x64',
      })
    ).toBeNull();

    const tally = buildTallyFeedbackUrl({
      baseUrl: 'https://tally.so/r/wxyz12',
      appVersion: '2.0.0',
      platform: 'darwin',
      arch: 'arm64',
      category: 'workflow-friction',
      feedback: 'Hard to spot active ports',
      wish: 'Pin running projects',
    });
    expect(tally).not.toBeNull();
    const parsedTally = new URL(tally!);
    expect(parsedTally.searchParams.get('v')).toBe('2.0.0');
    expect(parsedTally.searchParams.get('os')).toBe('darwin');
    expect(parsedTally.searchParams.get('arch')).toBe('arm64');
    expect(parsedTally.searchParams.get('category')).toBe('workflow-friction');
    expect(parsedTally.searchParams.get('feedback')).toBe('Hard to spot active ports');
    expect(parsedTally.searchParams.get('wish')).toBe('Pin running projects');
  });

  it('populates GitHub body description with full untruncated text and truncates oversized diagnostics cleanly', () => {
    const wishSentence =
      'I wish I could see all the used ports from all actively running projects in one view that just shows the used ports in numerical order.';
    const featureUrl = new URL(
      buildGitHubFeatureUrl({
        category: 'workflow-friction',
        friction: wishSentence,
        idealFlow: 'Sort active ports ascending in a unified view',
        appVersion: '2.0.0',
        platform: 'win32',
        arch: 'x64',
      })
    );

    // Full 135-char sentence fits cleanly in title without mid-word truncation
    expect(featureUrl.searchParams.get('title')).toBe(`[Workflow] ${wishSentence}`);
    expect(featureUrl.searchParams.get('labels')).toBe('enhancement');

    // Full text + 10x wish + OS/version are placed directly in GitHub's description (body) box
    const featureBody = featureUrl.searchParams.get('body') ?? '';
    expect(featureBody).toContain('### Workflow Friction');
    expect(featureBody).toContain(wishSentence);
    expect(featureBody).toContain('### What Would Make This 10x Better?');
    expect(featureBody).toContain('Sort active ports ascending in a unified view');
    expect(featureBody).toContain('- **OS:** Windows (`win32 · x64`)');
    expect(featureBody).toContain('- **App Version:** `2.0.0`');

    // Long multi-sentence paragraphs truncate title on a clean word/sentence boundary, never mid-word
    expect(truncateAtWordBoundary('word '.repeat(40).trim(), 80).endsWith('...')).toBe(true);
    expect(truncateAtWordBoundary('I wish I could see all running projects clearly', 35)).toBe(
      'I wish I could see all running...'
    );

    const hugeDiagnostics = `### Environment\n${'x'.repeat(9000)}`;
    const { url, diagnosticsTruncated } = buildGitHubBugUrl({
      title: 'Port detection stuck',
      whatHappened: 'Stayed on Starting even after server bound to 8000.',
      steps: '1. Click Start',
      appVersion: '2.0.0',
      platform: 'win32',
      arch: 'x64',
      includeDiagnostics: true,
      diagnosticsMarkdown: hugeDiagnostics,
      maxUrlLength: 2000,
    });

    expect(diagnosticsTruncated).toBe(true);
    expect(url.length).toBeLessThanOrEqual(2000);
    const parsed = new URL(url);
    expect(parsed.searchParams.get('title')).toBe('[Bug] Port detection stuck');
    expect(parsed.searchParams.get('labels')).toBe('bug');
    const bugBody = parsed.searchParams.get('body') ?? '';
    expect(bugBody).toContain('Stayed on Starting even after server bound to 8000.');
    expect(bugBody).toContain('truncated to fit URL limit');
  });

  it('validates .github/ISSUE_TEMPLATE/*.yml schemas and keeps blank_issues_enabled: true for body prefill', () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
    const bugYaml = YAML.parse(
      fs.readFileSync(path.join(repoRoot, '.github', 'ISSUE_TEMPLATE', 'bug_report.yml'), 'utf-8')
    ) as { body: Array<{ id?: string }> };
    const featureYaml = YAML.parse(
      fs.readFileSync(
        path.join(repoRoot, '.github', 'ISSUE_TEMPLATE', 'feature_request.yml'),
        'utf-8'
      )
    ) as { body: Array<{ id?: string }> };
    const configYaml = YAML.parse(
      fs.readFileSync(path.join(repoRoot, '.github', 'ISSUE_TEMPLATE', 'config.yml'), 'utf-8')
    ) as { blank_issues_enabled?: boolean };

    expect(configYaml.blank_issues_enabled).toBe(true);
    expect(bugYaml.body.some((item) => item.id === 'what-happened')).toBe(true);
    expect(bugYaml.body.some((item) => item.id === 'diagnostics')).toBe(true);
    expect(featureYaml.body.some((item) => item.id === 'friction')).toBe(true);
  });
});
