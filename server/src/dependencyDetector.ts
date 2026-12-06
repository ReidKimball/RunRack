import fs from 'node:fs';
import path from 'node:path';
import type { MissingDependencyInfo } from '../../shared/types.js';
import { detectMissingCommand } from './shellEnv.js';

const GLOBAL_RUNTIME_COMMANDS = new Set([
  'npm',
  'npx',
  'node',
  'pnpm',
  'yarn',
  'bun',
  'python',
  'python3',
  'py',
  'pip',
  'pip3',
  'uv',
  'poetry',
  'pipenv',
  'ruby',
  'bundle',
  'php',
  'composer',
  'go',
  'cargo',
  'rustc',
  'docker',
  'java',
  'mvn',
  'gradle',
]);

const PYTHON_TOOL_COMMANDS = new Set([
  'uvicorn',
  'fastapi',
  'flask',
  'streamlit',
  'django-admin',
  'gunicorn',
  'celery',
  'pytest',
  'hypercorn',
]);

export interface DependencyDetectionContext {
  outputLines: string[];
  exitCode: number | null;
  command: string;
  serviceCwd: string;
  projectRoot: string;
  platform?: NodeJS.Platform;
  existsSync?: (p: string) => boolean;
}

function joinPath(platform: NodeJS.Platform, ...parts: string[]): string {
  return platform === 'win32' ? path.win32.join(...parts) : path.posix.join(...parts);
}

function findDirContaining(
  dirs: string[],
  fileName: string,
  platform: NodeJS.Platform,
  existsSync: (p: string) => boolean
): string | null {
  for (const dir of dirs) {
    if (!dir) continue;
    if (existsSync(joinPath(platform, dir, fileName))) {
      return dir;
    }
  }
  return null;
}

function detectNodeInstallSpec(
  dirs: string[],
  platform: NodeJS.Platform,
  existsSync: (p: string) => boolean
): { installCommand: string; packageManagerLabel: string; installCwd: string } | null {
  const pkgDir = findDirContaining(dirs, 'package.json', platform, existsSync);
  if (!pkgDir) return null;

  const lockDirs = [pkgDir, ...dirs.filter((d) => d !== pkgDir)];
  const pnpmDir = findDirContaining(lockDirs, 'pnpm-lock.yaml', platform, existsSync);
  if (pnpmDir) {
    return { installCommand: 'pnpm install', packageManagerLabel: 'pnpm', installCwd: pnpmDir };
  }
  const bunLockDir =
    findDirContaining(lockDirs, 'bun.lock', platform, existsSync) ??
    findDirContaining(lockDirs, 'bun.lockb', platform, existsSync);
  if (bunLockDir) {
    return { installCommand: 'bun install', packageManagerLabel: 'bun', installCwd: bunLockDir };
  }
  const yarnDir = findDirContaining(lockDirs, 'yarn.lock', platform, existsSync);
  if (yarnDir) {
    return { installCommand: 'yarn install', packageManagerLabel: 'yarn', installCwd: yarnDir };
  }
  return { installCommand: 'npm install', packageManagerLabel: 'npm', installCwd: pkgDir };
}

function findExistingVenvPip(
  dirs: string[],
  platform: NodeJS.Platform,
  existsSync: (p: string) => boolean
): string | null {
  const venvNames = ['.venv', 'venv'];
  for (const dir of dirs) {
    for (const venvName of venvNames) {
      const pipCandidates =
        platform === 'win32'
          ? [
              joinPath(platform, dir, venvName, 'Scripts', 'pip.exe'),
              joinPath(platform, dir, venvName, 'Scripts', 'pip3.exe'),
            ]
          : [
              joinPath(platform, dir, venvName, 'bin', 'pip'),
              joinPath(platform, dir, venvName, 'bin', 'pip3'),
            ];
      for (const pipPath of pipCandidates) {
        if (existsSync(pipPath)) return pipPath;
      }
    }
  }
  return null;
}

function detectPythonInstallSpec(
  dirs: string[],
  platform: NodeJS.Platform,
  existsSync: (p: string) => boolean
): { installCommand: string; packageManagerLabel: string; installCwd: string } | null {
  const uvDir = findDirContaining(dirs, 'uv.lock', platform, existsSync);
  if (uvDir) {
    return { installCommand: 'uv sync', packageManagerLabel: 'uv', installCwd: uvDir };
  }

  const poetryDir = findDirContaining(dirs, 'poetry.lock', platform, existsSync);
  if (poetryDir) {
    return { installCommand: 'poetry install', packageManagerLabel: 'poetry', installCwd: poetryDir };
  }

  const pipenvDir = findDirContaining(dirs, 'Pipfile', platform, existsSync);
  if (pipenvDir) {
    return { installCommand: 'pipenv install', packageManagerLabel: 'pipenv', installCwd: pipenvDir };
  }

  const reqDir = findDirContaining(dirs, 'requirements.txt', platform, existsSync);
  if (reqDir) {
    const existingPip = findExistingVenvPip([reqDir, ...dirs], platform, existsSync);
    if (existingPip) {
      return {
        installCommand: `"${existingPip}" install -r requirements.txt`,
        packageManagerLabel: 'pip',
        installCwd: reqDir,
      };
    }
    const createAndInstall =
      platform === 'win32'
        ? 'python -m venv .venv && .venv\\Scripts\\pip.exe install -r requirements.txt'
        : 'python3 -m venv .venv && .venv/bin/pip install -r requirements.txt';
    return {
      installCommand: createAndInstall,
      packageManagerLabel: 'pip',
      installCwd: reqDir,
    };
  }

  const pyprojectDir = findDirContaining(dirs, 'pyproject.toml', platform, existsSync);
  if (pyprojectDir) {
    const existingPip = findExistingVenvPip([pyprojectDir, ...dirs], platform, existsSync);
    if (existingPip) {
      return {
        installCommand: `"${existingPip}" install -e .`,
        packageManagerLabel: 'pip',
        installCwd: pyprojectDir,
      };
    }
    const createAndInstall =
      platform === 'win32'
        ? 'python -m venv .venv && .venv\\Scripts\\pip.exe install -e .'
        : 'python3 -m venv .venv && .venv/bin/pip install -e .';
    return {
      installCommand: createAndInstall,
      packageManagerLabel: 'pip',
      installCwd: pyprojectDir,
    };
  }

  return null;
}

/**
 * Pure, cross-platform detector that identifies missing project dependencies from
 * failed service logs + manifest/lockfiles so Dev Launcher can offer 1-click Install & Retry.
 */
export function detectMissingDependency(
  ctx: DependencyDetectionContext
): MissingDependencyInfo | null {
  const platform = ctx.platform ?? process.platform;
  const existsSync = ctx.existsSync ?? ((p: string) => fs.existsSync(p));
  const searchDirs =
    ctx.serviceCwd && ctx.projectRoot && ctx.serviceCwd !== ctx.projectRoot
      ? [ctx.serviceCwd, ctx.projectRoot]
      : [ctx.serviceCwd || ctx.projectRoot];

  const joinedOutput = ctx.outputLines.join('\n');
  const missingCmd = detectMissingCommand(ctx.outputLines, ctx.exitCode, ctx.command);
  const missingCmdLower = missingCmd?.toLowerCase() ?? '';

  // Never suggest `npm install` / `pip install` if the global runtime/package manager itself is missing
  const isMissingGlobalRuntime = Boolean(missingCmdLower && GLOBAL_RUNTIME_COMMANDS.has(missingCmdLower));

  // 1. Python missing module or Python dev tool
  const pyModuleMatch = joinedOutput.match(
    /(?:ModuleNotFoundError|ImportError):\s*No module named ['"]([^'"]+)['"]/i
  );
  const pyNoModuleCliMatch = joinedOutput.match(/No module named ([a-zA-Z0-9_.-]+)/i);
  const pyMissingItem =
    pyModuleMatch?.[1] ??
    pyNoModuleCliMatch?.[1] ??
    (missingCmdLower && PYTHON_TOOL_COMMANDS.has(missingCmdLower) ? missingCmd : null);

  if (pyMissingItem && !isMissingGlobalRuntime) {
    const pySpec = detectPythonInstallSpec(searchDirs, platform, existsSync);
    if (pySpec) {
      return {
        ecosystem: 'python',
        missingItem: pyMissingItem,
        reason: `Missing Python dependency "${pyMissingItem}"`,
        installCommand: pySpec.installCommand,
        installCwd: pySpec.installCwd,
        packageManagerLabel: pySpec.packageManagerLabel,
      };
    }
  }

  // 2. Node / JS / TS missing local binary, missing module, or cross-OS native binary mismatch
  const nodeSpec = detectNodeInstallSpec(searchDirs, platform, existsSync);
  if (nodeSpec && !isMissingGlobalRuntime) {
    const hasNodeModules = existsSync(joinPath(platform, nodeSpec.installCwd, 'node_modules'));

    // Cross-OS native binary mismatch (e.g., node_modules copied between Windows and macOS)
    const nativeMismatch =
      /cannot find native binding/i.test(joinedOutput) ||
      /was built for a different platform/i.test(joinedOutput) ||
      /@rollup\/rollup-(?:darwin|win32|linux)/i.test(joinedOutput) ||
      /@esbuild\/(?:darwin|win32|linux)/i.test(joinedOutput);

    if (nativeMismatch) {
      return {
        ecosystem: 'node',
        missingItem: 'native binaries',
        reason: 'Node native binaries do not match this OS — reinstall dependencies',
        installCommand: nodeSpec.installCommand,
        installCwd: nodeSpec.installCwd,
        packageManagerLabel: nodeSpec.packageManagerLabel,
      };
    }

    // Vite unresolved dependency block:
    // "Error: The following dependencies are imported but could not be resolved:"
    // "  @mediapipe/tasks-vision (imported by ...)"
    // "Are they installed?"
    const viteUnresolvedIdx = ctx.outputLines.findIndex((line) =>
      /following dependencies are imported but could not be resolved/i.test(line)
    );
    if (
      viteUnresolvedIdx !== -1 &&
      (viteUnresolvedIdx + 1 < ctx.outputLines.length || ctx.exitCode !== null)
    ) {
      const nextLine = ctx.outputLines[viteUnresolvedIdx + 1]?.trim() ?? '';
      const depMatch = nextLine.match(/^([^\s(]+)/);
      const depName = depMatch?.[1] && !depMatch[1].startsWith('.') ? depMatch[1] : 'dependencies';
      return {
        ecosystem: 'node',
        missingItem: depName,
        reason: hasNodeModules
          ? `Missing package "${depName}"`
          : `Dependencies not installed ("${depName}" not found)`,
        installCommand: nodeSpec.installCommand,
        installCwd: nodeSpec.installCwd,
        packageManagerLabel: nodeSpec.packageManagerLabel,
      };
    }

    // Missing Node module / package
    const nodeModMatch =
      joinedOutput.match(/Cannot find (?:module|package) ['"]([^'"]+)['"]/i) ??
      joinedOutput.match(/ERR_MODULE_NOT_FOUND.*['"]([^'"]+)['"]/i) ??
      joinedOutput.match(/Failed to resolve import ['"]([^'"]+)['"]/i);

    if (nodeModMatch?.[1]) {
      const modName = nodeModMatch[1];
      // Skip relative local file imports like "./missing-file" — that's a code bug, not missing deps
      if (!modName.startsWith('.') && !modName.startsWith('/')) {
        return {
          ecosystem: 'node',
          missingItem: modName,
          reason: hasNodeModules
            ? `Missing package "${modName}"`
            : `Dependencies not installed ("${modName}" not found)`,
          installCommand: nodeSpec.installCommand,
          installCwd: nodeSpec.installCwd,
          packageManagerLabel: nodeSpec.packageManagerLabel,
        };
      }
    }

    // Missing local npm bin command (e.g., `sh: vite: command not found`, `'next' is not recognized`)
    if (missingCmd && !PYTHON_TOOL_COMMANDS.has(missingCmdLower)) {
      return {
        ecosystem: 'node',
        missingItem: missingCmd,
        reason: hasNodeModules
          ? `"${missingCmd}" missing from node_modules — run ${nodeSpec.installCommand}`
          : `Dependencies not installed ("${missingCmd}" not found)`,
        installCommand: nodeSpec.installCommand,
        installCwd: nodeSpec.installCwd,
        packageManagerLabel: nodeSpec.packageManagerLabel,
      };
    }
  }

  // 3. Ruby (Gemfile)
  const gemfileDir = findDirContaining(searchDirs, 'Gemfile', platform, existsSync);
  if (
    gemfileDir &&
    !isMissingGlobalRuntime &&
    (/Could not find .+ in locally installed gems/i.test(joinedOutput) ||
      /LoadError.*cannot load such file/i.test(joinedOutput) ||
      /Run `bundle install`/i.test(joinedOutput))
  ) {
    return {
      ecosystem: 'ruby',
      missingItem: 'gems',
      reason: 'Missing Ruby gems for this project',
      installCommand: 'bundle install',
      installCwd: gemfileDir,
      packageManagerLabel: 'bundle',
    };
  }

  // 4. PHP (composer.json)
  const composerDir = findDirContaining(searchDirs, 'composer.json', platform, existsSync);
  if (
    composerDir &&
    !isMissingGlobalRuntime &&
    (/vendor\/autoload\.php/i.test(joinedOutput) ||
      (!existsSync(joinPath(platform, composerDir, 'vendor')) && ctx.exitCode !== 0))
  ) {
    return {
      ecosystem: 'php',
      missingItem: 'vendor',
      reason: 'Missing PHP Composer dependencies (vendor/)',
      installCommand: 'composer install',
      installCwd: composerDir,
      packageManagerLabel: 'composer',
    };
  }

  // 5. Go (go.mod)
  const goModDir = findDirContaining(searchDirs, 'go.mod', platform, existsSync);
  if (
    goModDir &&
    !isMissingGlobalRuntime &&
    (/missing go\.sum entry/i.test(joinedOutput) ||
      /no required module provides package/i.test(joinedOutput))
  ) {
    return {
      ecosystem: 'go',
      missingItem: 'go modules',
      reason: 'Missing Go module dependencies',
      installCommand: 'go mod tidy && go mod download',
      installCwd: goModDir,
      packageManagerLabel: 'go',
    };
  }

  return null;
}
