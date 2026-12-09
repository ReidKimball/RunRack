import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import type {
  ExpectedPortSource,
  LauncherSettings,
  ProjectState,
  ServiceDefinition,
  ServiceState,
} from '../../shared/types.js';
import { toDisplayPath } from './config.js';
import type { AppLogger } from './diagnostics.js';
import { getProjectOverride, type OverridesMap } from './overrides.js';

type DiscoveryLogger = Pick<AppLogger, 'warn' | 'error'>;

interface ManifestService {
  id?: string;
  name: string;
  framework?: string;
  command: string;
  cwd?: string;
  expectedPort?: number;
}

interface RunRackManifest {
  name?: string;
  stackBadges?: string[];
  services: ManifestService[];
}

interface PackageJson {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'project';
}

function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return null;
  }
}

function detectPackageManager(dir: string): 'pnpm' | 'bun' | 'yarn' | 'npm' {
  if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(dir, 'bun.lock')) || fs.existsSync(path.join(dir, 'bun.lockb'))) {
    return 'bun';
  }
  if (fs.existsSync(path.join(dir, 'yarn.lock'))) return 'yarn';
  return 'npm';
}

function runScriptCommand(pm: 'pnpm' | 'bun' | 'yarn' | 'npm', scriptName: string): string {
  if (pm === 'yarn') return `yarn ${scriptName}`;
  if (pm === 'pnpm') return `pnpm ${scriptName}`;
  if (pm === 'bun') return `bun run ${scriptName}`;
  return `npm run ${scriptName}`;
}

function parsePortFromCommand(cmd: string): number | undefined {
  const match = cmd.match(/(?:--port|-p|PORT=)\s*=?\s*(\d{2,5})/i);
  if (match) {
    const port = Number(match[1]);
    if (port >= 80 && port <= 65535) return port;
  }
  return undefined;
}

function inferFramework(
  cmd: string,
  deps: Record<string, string>,
  fallbackName?: string
): { framework?: string; badge?: string; expectedPort?: number; expectedPortSource?: ExpectedPortSource } {
  const lower = cmd.toLowerCase();
  const explicitPort = parsePortFromCommand(cmd);
  const withPort = (
    fallbackPort?: number
  ): { expectedPort?: number; expectedPortSource?: ExpectedPortSource } => {
    if (explicitPort !== undefined) {
      return { expectedPort: explicitPort, expectedPortSource: 'explicit' };
    }
    if (fallbackPort !== undefined) {
      return { expectedPort: fallbackPort, expectedPortSource: 'inferred' };
    }
    return {};
  };

  if (lower.includes('next dev') || lower.includes('next start')) {
    return { framework: 'Next.js', badge: 'Next', ...withPort(3000) };
  }
  if (lower.includes('vite')) {
    const badge = deps.react ? 'Vite' : 'Vite';
    return { framework: 'Vite', badge, ...withPort(5173) };
  }
  if (lower.includes('astro')) {
    return { framework: 'Astro', badge: 'Astro', ...withPort(4321) };
  }
  if (lower.includes('nuxt')) {
    return { framework: 'Nuxt', badge: 'Nuxt', ...withPort(3000) };
  }
  if (lower.includes('uvicorn') || lower.includes('fastapi')) {
    return { framework: 'FastAPI', badge: 'FastAPI', ...withPort(8000) };
  }
  if (lower.includes('streamlit')) {
    return { framework: 'Streamlit', badge: 'Streamlit', ...withPort(8501) };
  }
  if (lower.includes('flask')) {
    return { framework: 'Flask', badge: 'Flask', ...withPort(5000) };
  }
  if (lower.includes('manage.py')) {
    return { framework: 'Django', badge: 'Django', ...withPort(8000) };
  }
  if (lower.includes('tsx') || lower.includes('ts-node') || lower.includes('nodemon') || lower.includes('node ')) {
    if (deps.express) return { framework: 'Express', badge: 'Express', ...withPort() };
    if (deps.fastify) return { framework: 'Fastify', badge: 'Fastify', ...withPort() };
    if (deps.hono) return { framework: 'Hono', badge: 'Hono', ...withPort() };
    return { framework: 'Node', badge: 'Node', ...withPort() };
  }
  if (deps.next) return { framework: 'Next.js', badge: 'Next', ...withPort(3000) };
  if (deps.vite) return { framework: 'Vite', badge: 'Vite', ...withPort(5173) };
  if (deps.express) return { framework: 'Express', badge: 'Express', ...withPort() };
  if (fallbackName) return { framework: fallbackName, badge: fallbackName, ...withPort() };
  return { ...withPort() };
}

function findPythonInVenvDir(venvDir: string): string | null {
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(venvDir, 'Scripts', 'python.exe'),
          path.join(venvDir, 'bin', 'python3'),
          path.join(venvDir, 'bin', 'python'),
        ]
      : [
          path.join(venvDir, 'bin', 'python3'),
          path.join(venvDir, 'bin', 'python'),
          path.join(venvDir, 'Scripts', 'python.exe'),
        ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return `"${candidate}"`;
  }
  return null;
}

export function findPythonExecutable(serviceDir: string, projectDir: string): string {
  const candidates = [serviceDir, projectDir];
  for (const base of candidates) {
    const direct = findPythonInVenvDir(path.join(base, '.venv'));
    if (direct) return direct;
    try {
      for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
        if (entry.isDirectory() && (entry.name.startsWith('.venv') || entry.name === 'venv')) {
          const found = findPythonInVenvDir(path.join(base, entry.name));
          if (found) return found;
        }
      }
    } catch {
      // ignore unreadable dirs
    }
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

function detectPythonService(
  dir: string,
  projectDir: string,
  serviceName: string
): { service: ServiceDefinition; badge: string } | null {
  const reqPath = path.join(dir, 'requirements.txt');
  const pyprojectPath = path.join(dir, 'pyproject.toml');
  const appPy = path.join(dir, 'app.py');
  const mainPy = path.join(dir, 'main.py');
  const managePy = path.join(dir, 'manage.py');

  const hasEntry =
    fs.existsSync(appPy) || fs.existsSync(mainPy) || fs.existsSync(managePy);
  if (!hasEntry) return null;

  let depsText = '';
  if (fs.existsSync(reqPath)) {
    try {
      depsText += fs.readFileSync(reqPath, 'utf-8').toLowerCase();
    } catch {
      // ignore
    }
  }
  if (fs.existsSync(pyprojectPath)) {
    try {
      depsText += '\n' + fs.readFileSync(pyprojectPath, 'utf-8').toLowerCase();
    } catch {
      // ignore
    }
  }

  let entryContent = '';
  const entryFile = fs.existsSync(appPy) ? 'app.py' : fs.existsSync(mainPy) ? 'main.py' : 'manage.py';
  try {
    entryContent = fs.readFileSync(path.join(dir, entryFile), 'utf-8').toLowerCase();
  } catch {
    // ignore
  }

  // Avoid picking up random non-server helper scripts unless web/server indicators exist
  const looksLikeServer =
    fs.existsSync(managePy) ||
    depsText.includes('fastapi') ||
    depsText.includes('uvicorn') ||
    depsText.includes('flask') ||
    depsText.includes('streamlit') ||
    depsText.includes('gradio') ||
    entryContent.includes('fastapi') ||
    entryContent.includes('uvicorn') ||
    entryContent.includes('flask(') ||
    entryContent.includes('streamlit') ||
    entryContent.includes('app.run(');

  if (!looksLikeServer) return null;

  const py = findPythonExecutable(dir, projectDir);

  if (fs.existsSync(managePy)) {
    return {
      service: {
        id: slugify(serviceName),
        name: serviceName,
        framework: 'Django',
        command: `${py} manage.py runserver`,
        cwd: dir,
        expectedPort: 8000,
        expectedPortSource: 'inferred',
      },
      badge: 'Django',
    };
  }
  if (depsText.includes('streamlit') || entryContent.includes('streamlit')) {
    return {
      service: {
        id: slugify(serviceName),
        name: serviceName,
        framework: 'Streamlit',
        command: `${py} -m streamlit run ${entryFile}`,
        cwd: dir,
        expectedPort: 8501,
        expectedPortSource: 'inferred',
      },
      badge: 'Streamlit',
    };
  }
  if (
    (depsText.includes('fastapi') || entryContent.includes('fastapi')) &&
    (depsText.includes('uvicorn') || entryContent.includes('uvicorn'))
  ) {
    const mod = entryFile.replace(/\.py$/, '');
    const command = entryContent.includes('uvicorn.run')
      ? `${py} ${entryFile}`
      : `${py} -m uvicorn ${mod}:app --reload`;
    return {
      service: {
        id: slugify(serviceName),
        name: serviceName,
        framework: 'FastAPI',
        command,
        cwd: dir,
        expectedPort: 8000,
        expectedPortSource: 'inferred',
      },
      badge: 'FastAPI',
    };
  }
  if (depsText.includes('flask') || entryContent.includes('flask(')) {
    return {
      service: {
        id: slugify(serviceName),
        name: serviceName,
        framework: 'Flask',
        command: `${py} ${entryFile}`,
        cwd: dir,
        expectedPort: 5000,
        expectedPortSource: 'inferred',
      },
      badge: 'Flask',
    };
  }
  return {
    service: {
      id: slugify(serviceName),
      name: serviceName,
      framework: 'Python',
      command: `${py} ${entryFile}`,
      cwd: dir,
      expectedPort: 8000,
      expectedPortSource: 'inferred',
    },
    badge: 'Python',
  };
}

function detectNodeServices(
  dir: string,
  defaultName?: string
): { services: ServiceDefinition[]; badges: string[] } {
  const pkg = readJsonSafe<PackageJson>(path.join(dir, 'package.json'));
  if (!pkg || !pkg.scripts) return { services: [], badges: [] };

  const deps: Record<string, string> = {
    ...(pkg.dependencies ?? {}),
    ...(pkg.devDependencies ?? {}),
  };
  const pm = detectPackageManager(dir);
  const scripts = pkg.scripts;
  const services: ServiceDefinition[] = [];
  const badges: string[] = [];

  // Smart split: if `dev` uses `concurrently` and matching `dev:*` scripts exist, expose them individually
  const devScript = scripts.dev ?? '';
  const subDevKeys = Object.keys(scripts).filter(
    (k) => k.startsWith('dev:') && k.length > 4 && !k.includes('inspect') && !k.includes('debug')
  );

  if (
    subDevKeys.length >= 2 &&
    (devScript.includes('concurrently') || devScript.includes('npm-run-all') || devScript.includes('run-p'))
  ) {
    for (const key of subDevKeys) {
      const shortName = key.slice(4); // e.g., "server", "client", "web", "api"
      const rawCmd = scripts[key];
      const info = inferFramework(rawCmd, deps);
      if (info.badge && !badges.includes(info.badge)) badges.push(info.badge);
      services.push({
        id: slugify(shortName),
        name: shortName,
        framework: info.framework,
        command: runScriptCommand(pm, key),
        cwd: dir,
        expectedPort: info.expectedPort,
        expectedPortSource: info.expectedPortSource,
      });
    }
    return { services, badges };
  }

  if (scripts.dev) {
    const info = inferFramework(scripts.dev, deps);
    const serviceName =
      defaultName ??
      (info.framework === 'Vite'
        ? 'vite'
        : info.framework === 'Next.js'
          ? 'next'
          : 'web');
    if (info.badge) badges.push(info.badge);
    if (deps.react && !badges.includes('React') && info.badge !== 'Next') {
      badges.push('React');
    }
    services.push({
      id: slugify(serviceName),
      name: serviceName,
      framework: info.framework,
      command: runScriptCommand(pm, 'dev'),
      cwd: dir,
      expectedPort: info.expectedPort,
      expectedPortSource: info.expectedPortSource,
    });
    return { services, badges };
  }

  // Fallback to `start` only if web framework is clearly present
  const hasWebDep = Boolean(deps.next || deps.vite || deps.express || deps.fastify || deps.react || deps.astro);
  if (scripts.start && hasWebDep) {
    const info = inferFramework(scripts.start, deps);
    const serviceName = defaultName ?? 'app';
    if (info.badge) badges.push(info.badge);
    services.push({
      id: slugify(serviceName),
      name: serviceName,
      framework: info.framework,
      command: runScriptCommand(pm, 'start'),
      cwd: dir,
      expectedPort: info.expectedPort,
      expectedPortSource: info.expectedPortSource,
    });
  }

  return { services, badges };
}

function detectMprocs(projectDir: string): { services: ServiceDefinition[]; badges: string[] } | null {
  const mprocsPath = path.join(projectDir, 'mprocs.yaml');
  if (!fs.existsSync(mprocsPath)) return null;
  try {
    const parsed = YAML.parse(fs.readFileSync(mprocsPath, 'utf-8')) as {
      procs?: Record<string, string | { shell?: string; cmd?: string[]; cwd?: string }>;
    };
    if (!parsed?.procs || typeof parsed.procs !== 'object') return null;

    const services: ServiceDefinition[] = [];
    const badges: string[] = [];
    for (const [name, entry] of Object.entries(parsed.procs)) {
      let command = '';
      let cwd = projectDir;
      if (typeof entry === 'string') {
        command = entry;
      } else if (entry && typeof entry === 'object') {
        if (typeof entry.shell === 'string') command = entry.shell;
        else if (Array.isArray(entry.cmd)) command = entry.cmd.join(' ');
        if (typeof entry.cwd === 'string') {
          cwd = path.isAbsolute(entry.cwd) ? entry.cwd : path.resolve(projectDir, entry.cwd);
        }
      }
      if (!command.trim()) continue;
      const info = inferFramework(command, {});
      if (info.badge && !badges.includes(info.badge)) badges.push(info.badge);
      services.push({
        id: slugify(name),
        name,
        framework: info.framework,
        command,
        cwd,
        expectedPort: info.expectedPort,
        expectedPortSource: info.expectedPortSource,
      });
    }
    return services.length > 0 ? { services, badges } : null;
  } catch {
    return null;
  }
}

function toInitialServiceState(def: ServiceDefinition): ServiceState {
  return {
    ...def,
    status: 'stopped',
  };
}

function discoverSingleProject(
  projectDir: string,
  usedIds: Set<string>,
  overrides: OverridesMap
): ProjectState | null {
  const folderName = path.basename(projectDir);

  const allocateId = (base: string): string => {
    let candidate = slugify(base);
    let idx = 2;
    while (usedIds.has(candidate)) {
      candidate = `${slugify(base)}-${idx++}`;
    }
    usedIds.add(candidate);
    return candidate;
  };

  // 0. User-configured in-app service overrides (.runrack-data/overrides.json or legacy .dev-launcher-data/overrides.json)
  const override = getProjectOverride(projectDir, overrides);
  if (override && Array.isArray(override.services) && override.services.length > 0) {
    const badges = Array.from(
      new Set(
        override.services
          .map((s) => s.framework?.trim())
          .filter((b): b is string => Boolean(b))
      )
    ).slice(0, 3);
    return {
      id: allocateId(folderName),
      name: folderName,
      path: projectDir,
      displayPath: toDisplayPath(projectDir),
      stackBadges: badges,
      services: override.services.map((s) =>
        toInitialServiceState({
          ...s,
          expectedPortSource: s.expectedPort ? 'explicit' : undefined,
        })
      ),
      runningCount: 0,
      totalCount: override.services.length,
      source: 'override',
      hasCustomOverrides: true,
    };
  }

  // 1. Explicit runrack.json manifest (with legacy dev-launcher.json fallback)
  const manifest =
    readJsonSafe<RunRackManifest>(path.join(projectDir, 'runrack.json')) ??
    readJsonSafe<RunRackManifest>(path.join(projectDir, 'dev-launcher.json'));
  if (manifest && Array.isArray(manifest.services) && manifest.services.length > 0) {
    const services: ServiceDefinition[] = manifest.services
      .filter((s) => s && typeof s.name === 'string' && typeof s.command === 'string')
      .map((s) => {
        const expectedPort = s.expectedPort ?? parsePortFromCommand(s.command);
        return {
          id: slugify(s.id ?? s.name),
          name: s.name,
          framework: s.framework,
          command: s.command,
          cwd: s.cwd ? (path.isAbsolute(s.cwd) ? s.cwd : path.resolve(projectDir, s.cwd)) : projectDir,
          expectedPort,
          expectedPortSource: expectedPort ? ('explicit' as const) : undefined,
        };
      });
    if (services.length > 0) {
      return {
        id: allocateId(manifest.name ?? folderName),
        name: manifest.name ?? folderName,
        path: projectDir,
        displayPath: toDisplayPath(projectDir),
        stackBadges: manifest.stackBadges ?? [],
        services: services.map(toInitialServiceState),
        runningCount: 0,
        totalCount: services.length,
        source: 'manifest',
      };
    }
  }

  // 2. mprocs.yaml
  const mprocs = detectMprocs(projectDir);
  if (mprocs) {
    return {
      id: allocateId(folderName),
      name: folderName,
      path: projectDir,
      displayPath: toDisplayPath(projectDir),
      stackBadges: mprocs.badges.slice(0, 3),
      services: mprocs.services.map(toInitialServiceState),
      runningCount: 0,
      totalCount: mprocs.services.length,
      source: 'mprocs',
    };
  }

  // 3. Root package.json + optional Python service
  const services: ServiceDefinition[] = [];
  const badges: string[] = [];

  const rootNode = detectNodeServices(projectDir);
  for (const s of rootNode.services) services.push(s);
  for (const b of rootNode.badges) {
    if (!badges.includes(b)) badges.push(b);
  }

  // 4. Multi-directory split projects (frontend/web/client + backend/server/api)
  if (services.length === 0) {
    const subDirs: Array<{ folder: string; label: string }> = [
      { folder: 'frontend', label: 'web' },
      { folder: 'web', label: 'web' },
      { folder: 'client', label: 'client' },
      { folder: 'backend', label: 'api' },
      { folder: 'server', label: 'server' },
      { folder: 'api', label: 'api' },
    ];
    const seenIds = new Set<string>();
    for (const sub of subDirs) {
      const subPath = path.join(projectDir, sub.folder);
      if (!fs.existsSync(subPath) || !fs.statSync(subPath).isDirectory()) continue;

      const nodeRes = detectNodeServices(subPath, sub.label);
      if (nodeRes.services.length > 0) {
        for (const svc of nodeRes.services) {
          if (!seenIds.has(svc.id)) {
            seenIds.add(svc.id);
            services.push(svc);
          }
        }
        for (const b of nodeRes.badges) {
          if (!badges.includes(b)) badges.push(b);
        }
        continue;
      }

      const pyRes = detectPythonService(subPath, projectDir, sub.label);
      if (pyRes && !seenIds.has(pyRes.service.id)) {
        seenIds.add(pyRes.service.id);
        services.push(pyRes.service);
        if (!badges.includes(pyRes.badge)) badges.push(pyRes.badge);
      }
    }
  }

  // 5. Root Python project if still empty
  if (services.length === 0) {
    const rootPy = detectPythonService(projectDir, projectDir, 'api');
    if (rootPy) {
      services.push(rootPy.service);
      badges.push(rootPy.badge);
    }
  }

  if (services.length === 0) return null;

  // Deduplicate service IDs safely
  const finalServices: ServiceState[] = [];
  const usedServiceIds = new Set<string>();
  for (const svc of services) {
    let sid = svc.id;
    let n = 2;
    while (usedServiceIds.has(sid)) {
      sid = `${svc.id}-${n++}`;
    }
    usedServiceIds.add(sid);
    finalServices.push(toInitialServiceState({ ...svc, id: sid }));
  }

  return {
    id: allocateId(folderName),
    name: folderName,
    path: projectDir,
    displayPath: toDisplayPath(projectDir),
    stackBadges: badges.slice(0, 3),
    services: finalServices,
    runningCount: 0,
    totalCount: finalServices.length,
    source: 'auto',
  };
}

export async function discoverProjects(
  settings: LauncherSettings,
  overrides: OverridesMap = {},
  logger?: DiscoveryLogger
): Promise<ProjectState[]> {
  const ignoredLower = new Set(settings.ignoredFolders.map((f) => f.toLowerCase()));
  const selfDir = path.normalize(process.cwd()).toLowerCase();
  const usedIds = new Set<string>();
  const projects: ProjectState[] = [];

  for (const rootFolder of settings.rootFolders) {
    const normalizedRoot = path.normalize(rootFolder);
    if (!fs.existsSync(normalizedRoot)) {
      logger?.warn('discovery', `Configured root folder does not exist: ${normalizedRoot}`);
      continue;
    }

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(normalizedRoot, { withFileTypes: true });
    } catch (err) {
      logger?.warn(
        'discovery',
        `Unable to read root folder ${normalizedRoot}: ${err instanceof Error ? err.message : String(err)}`
      );
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('.')) continue;
      if (ignoredLower.has(entry.name.toLowerCase())) continue;

      const fullPath = path.join(normalizedRoot, entry.name);
      if (path.normalize(fullPath).toLowerCase() === selfDir) continue;

      try {
        const discovered = discoverSingleProject(fullPath, usedIds, overrides);
        if (discovered) {
          projects.push(discovered);
        }
      } catch (err) {
        logger?.warn(
          'discovery',
          `Skipped ${entry.name} due to scan error: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  projects.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return projects;
}

export function watchRootFolders(rootFolders: string[], onChange: () => void): () => void {
  const watchers: fs.FSWatcher[] = [];
  let timer: NodeJS.Timeout | null = null;

  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      onChange();
    }, 750);
  };

  for (const root of rootFolders) {
    try {
      if (!fs.existsSync(root)) continue;
      const watcher = fs.watch(root, { persistent: false }, () => {
        schedule();
      });
      watcher.on('error', () => {
        // Ignore transient watch errors on Windows
      });
      watchers.push(watcher);
    } catch {
      // Skip folders that cannot be watched
    }
  }

  return () => {
    if (timer) clearTimeout(timer);
    for (const w of watchers) {
      try {
        w.close();
      } catch {
        // ignore
      }
    }
  };
}
