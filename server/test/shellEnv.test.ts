import { describe, expect, it } from 'vitest';
import {
  buildAugmentedPath,
  buildCleanChildEnv,
  detectMissingCommand,
  findLatestNvmBinDir,
  formatMissingCommandHint,
  getCommonToolchainPaths,
  parseLoginShellPathOutput,
} from '../src/shellEnv.js';

describe('shellEnv cross-platform helpers', () => {
  it('parses login shell PATH between markers while ignoring shell banners', () => {
    const noisyOutput = [
      'Welcome to Oh My Zsh!',
      'Last login: Sun Dec 6 13:45:00 on ttys001',
      '__DEV_LAUNCHER_PATH_START__/opt/homebrew/bin:/Users/reid/.nvm/versions/node/v22.12.0/bin:/usr/bin:/bin__DEV_LAUNCHER_PATH_END__',
      'extra trailing line',
    ].join('\n');

    expect(parseLoginShellPathOutput(noisyOutput)).toBe(
      '/opt/homebrew/bin:/Users/reid/.nvm/versions/node/v22.12.0/bin:/usr/bin:/bin'
    );
    expect(parseLoginShellPathOutput('no markers here')).toBeNull();
  });

  it('merges and deduplicates PATH entries preserving priority on darwin and win32', () => {
    const macPath = buildAugmentedPath(
      ['/opt/homebrew/bin:/usr/bin', '/usr/bin:/bin', ['/opt/homebrew/bin', '/Users/reid/.bun/bin']],
      'darwin'
    );
    expect(macPath).toBe('/opt/homebrew/bin:/usr/bin:/bin:/Users/reid/.bun/bin');

    const winPath = buildAugmentedPath(
      [
        'C:\\Program Files\\nodejs;C:\\Windows\\System32',
        ['c:\\program files\\nodejs', 'C:\\Users\\Reid\\AppData\\Roaming\\npm'],
      ],
      'win32'
    );
    expect(winPath).toBe(
      'C:\\Program Files\\nodejs;C:\\Windows\\System32;C:\\Users\\Reid\\AppData\\Roaming\\npm'
    );
  });

  it('picks the newest semver nvm Node bin directory on macOS/Linux', () => {
    const existing = new Set([
      '/Users/reid/.nvm/versions/node',
      '/Users/reid/.nvm/versions/node/v18.20.4/bin',
      '/Users/reid/.nvm/versions/node/v22.11.0/bin',
      '/Users/reid/.nvm/versions/node/v20.9.0/bin',
    ]);
    const latest = findLatestNvmBinDir(
      '/Users/reid',
      () => ['v18.20.4', 'v20.9.0', 'v22.11.0', 'README'],
      (p) => existing.has(p)
    );
    expect(latest).toBe('/Users/reid/.nvm/versions/node/v22.11.0/bin');
  });

  it('returns existing common toolchain paths for darwin and win32', () => {
    const macExisting = new Set([
      '/opt/homebrew/bin',
      '/Users/reid/.bun/bin',
      '/Users/reid/.t3/bin',
    ]);
    const macDirs = getCommonToolchainPaths(
      'darwin',
      '/Users/reid',
      {},
      (p) => macExisting.has(p),
      () => []
    );
    expect(macDirs).toEqual(['/opt/homebrew/bin', '/Users/reid/.bun/bin', '/Users/reid/.t3/bin']);

    const winExisting = new Set([
      'C:\\Users\\Reid\\AppData\\Roaming\\npm',
      'C:\\Users\\Reid\\.t3\\bin',
    ]);
    const winDirs = getCommonToolchainPaths(
      'win32',
      'C:\\Users\\Reid',
      { APPDATA: 'C:\\Users\\Reid\\AppData\\Roaming' },
      (p) => winExisting.has(p)
    );
    expect(winDirs).toEqual([
      'C:\\Users\\Reid\\AppData\\Roaming\\npm',
      'C:\\Users\\Reid\\.t3\\bin',
    ]);
  });

  it('detects missing commands across POSIX sh/zsh/bash and Windows cmd/PowerShell', () => {
    expect(detectMissingCommand(['/bin/sh: npm: command not found'], 127)).toBe('npm');
    expect(detectMissingCommand(['zsh:1: command not found: pnpm'], 127)).toBe('pnpm');
    expect(detectMissingCommand(['bash: line 1: uv: command not found'], 127)).toBe('uv');
    expect(
      detectMissingCommand(
        ["'npm' is not recognized as an internal or external command,"],
        1
      )
    ).toBe('npm');
    expect(
      detectMissingCommand(
        ["The term 'uvicorn' is not recognized as the name of a cmdlet"],
        1
      )
    ).toBe('uvicorn');
    expect(detectMissingCommand([], 127, 'bun run dev')).toBe('bun');
    expect(detectMissingCommand(['SyntaxError: unexpected token'], 1, 'npm run dev')).toBeNull();
  });

  it('formats actionable missing-command hints', () => {
    const macHint = formatMissingCommandHint('npm', 'darwin');
    expect(macHint).toContain('"npm" was not found in PATH');
    expect(macHint).toContain('brew install node');

    const winHint = formatMissingCommandHint('npm', 'win32');
    expect(winHint).toContain('"npm" was not found in PATH');
    expect(winHint).toContain('nodejs.org');
  });

  it('strips inherited npm lifecycle vars and Dev Launcher node_modules/.bin from child env', () => {
    const cleanWin = buildCleanChildEnv(
      {
        Path: 'C:\\Users\\Reid\\dev launcher\\node_modules\\.bin;C:\\Program Files\\nodejs;C:\\Windows\\System32',
        npm_lifecycle_event: 'desktop',
        npm_package_name: 'dev-launcher',
        INIT_CWD: 'C:\\Users\\Reid\\dev launcher',
        USERPROFILE: 'C:\\Users\\Reid',
      },
      'win32'
    );
    expect(cleanWin.Path).toBe('C:\\Program Files\\nodejs;C:\\Windows\\System32');
    expect(cleanWin.npm_lifecycle_event).toBeUndefined();
    expect(cleanWin.npm_package_name).toBeUndefined();
    expect(cleanWin.INIT_CWD).toBeUndefined();
    expect(cleanWin.USERPROFILE).toBe('C:\\Users\\Reid');
    expect(cleanWin.NO_COLOR).toBe('1');
  });
});
