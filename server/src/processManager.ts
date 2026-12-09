import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import type {
  LauncherSettings,
  LogEntry,
  LogLevel,
  PortDrift,
  PreflightCheckResult,
  PreflightPortConflict,
  ProjectState,
  ServerEvent,
  ServiceState,
  SnapshotPayload,
  StartConflictAction,
} from '../../shared/types.js';
import { getAvailableIdes } from './systemActions.js';
import type { AppLogger } from './diagnostics.js';
import {
  loadLearnedPorts,
  makeLearnedPortKey,
  resolveTargetPort,
  saveLearnedPort,
  type LearnedPortsMap,
} from './learnedPorts.js';
import {
  extractConflictPortFromLine,
  extractPortDriftFromLine,
  findProcessOnPort,
  isPortOccupiedTcp,
  killPortProcess,
  scanListeningPorts,
  type ManagedProcessInfo,
} from './portScanner.js';
import { detectMissingDependency } from './dependencyDetector.js';
import { findPythonExecutable } from './discovery.js';
import {
  buildCleanChildEnv,
  detectMissingCommand,
  formatMissingCommandHint,
} from './shellEnv.js';

const MAX_LOGS_PER_SERVICE = 500;
const ANSI_REGEX = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;

interface RunningHandle {
  child: ChildProcess;
  pid: number;
  projectId: string;
  serviceId: string;
  serviceName: string;
  command: string;
  startedAt: number;
  promoteTimer?: NodeJS.Timeout;
  stoppingIntentional: boolean;
  recentLines: string[];
  missingCommandHintEmitted?: boolean;
  driftedFromPort?: number;
}

function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, '');
}

function formatTime(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function detectUrlFromLine(line: string): { port: number; url: string } | null {
  const urlMatch = line.match(
    /(https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(\d{2,5}))(?:\/[^\s]*)?/i
  );
  if (urlMatch) {
    const port = Number(urlMatch[2]);
    if (port >= 80 && port <= 65535) {
      const protocol = urlMatch[1].toLowerCase().startsWith('https') ? 'https' : 'http';
      return { port, url: `${protocol}://localhost:${port}` };
    }
  }

  const portMatch = line.match(
    /(?:listening(?:\s+on)?(?:\s+port)?|running\s+on(?:\s+port)?|started\s+server\s+on(?:\s+port)?)\s*:?\s*(\d{2,5})\b/i
  );
  if (portMatch) {
    const port = Number(portMatch[1]);
    if (port >= 80 && port <= 65535) {
      return { port, url: `http://localhost:${port}` };
    }
  }

  return null;
}

function classifyLogLevel(line: string, stream: 'stdout' | 'stderr' | 'system'): LogLevel {
  const lower = line.toLowerCase();
  if (
    lower.includes('error') ||
    lower.includes('traceback') ||
    lower.includes('eaddrinuse') ||
    lower.includes('exception') ||
    /\b5\d\d\b/.test(line)
  ) {
    return 'error';
  }
  if (lower.includes('warn') || /\b4\d\d\b/.test(line)) {
    return 'warn';
  }
  if (
    /\b20[014]\b/.test(line) ||
    lower.includes('ready in') ||
    lower.includes('application startup complete') ||
    lower.includes('compiled successfully')
  ) {
    return 'success';
  }
  if (
    stream === 'system' ||
    lower.startsWith('info') ||
    lower.includes('local:') ||
    lower.includes('uvicorn running') ||
    lower.includes('vite v') ||
    lower.includes('next.js')
  ) {
    return 'info';
  }
  if (stream === 'stderr') return 'warn';
  return 'plain';
}

function killProcessTreeWindows(pid: number): Promise<void> {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {
        resolve();
      });
    } else {
      const sendSignal = (sig: NodeJS.Signals) => {
        try {
          process.kill(-pid, sig);
        } catch {
          try {
            process.kill(pid, sig);
          } catch {
            // already dead
          }
        }
      };
      sendSignal('SIGTERM');
      const escalate = setTimeout(() => {
        sendSignal('SIGKILL');
        resolve();
      }, 1200);
      escalate.unref?.();
      // Check quickly if process already exited
      setTimeout(() => {
        try {
          process.kill(pid, 0);
        } catch {
          clearTimeout(escalate);
          resolve();
        }
      }, 250).unref?.();
    }
  });
}

export function parseUnixPsMemoryMb(stdout: string, rootPids: number[]): Map<number, number> {
  const childrenMap = new Map<number, number[]>();
  const rssKibByPid = new Map<number, number>();

  for (const rawLine of stdout.split(/\r?\n/)) {
    const parts = rawLine.trim().split(/\s+/);
    if (parts.length < 3) continue;
    const pid = Number(parts[0]);
    const ppid = Number(parts[1]);
    const rssKib = Number(parts[2]);
    if (!Number.isInteger(pid) || !Number.isInteger(ppid) || Number.isNaN(rssKib)) continue;
    rssKibByPid.set(pid, rssKib);
    const arr = childrenMap.get(ppid) ?? [];
    arr.push(pid);
    childrenMap.set(ppid, arr);
  }

  const totals = new Map<number, number>();
  for (const rootPid of rootPids) {
    let totalKib = 0;
    const visited = new Set<number>();
    const queue = [rootPid];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      totalKib += rssKibByPid.get(cur) ?? 0;
      for (const childPid of childrenMap.get(cur) ?? []) {
        if (!visited.has(childPid)) queue.push(childPid);
      }
    }
    totals.set(rootPid, Math.round(totalKib / 1024));
  }
  return totals;
}

function queryProcessTreeMemoryMb(rootPids: number[]): Promise<Map<number, number>> {
  return new Promise((resolve) => {
    if (rootPids.length === 0) {
      resolve(new Map());
      return;
    }

    if (process.platform !== 'win32') {
      execFile(
        'ps',
        ['-eo', 'pid=,ppid=,rss='],
        { timeout: 4000, maxBuffer: 2 * 1024 * 1024 },
        (err, stdout) => {
          if (err || !stdout.trim()) {
            resolve(new Map());
            return;
          }
          resolve(parseUnixPsMemoryMb(stdout, rootPids));
        }
      );
      return;
    }

    const psScript =
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize | ConvertTo-Json -Compress';
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { windowsHide: true, timeout: 4500, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout.trim()) {
          resolve(new Map());
          return;
        }
        try {
          const parsed = JSON.parse(stdout) as
            | Array<{ ProcessId: number; ParentProcessId: number; WorkingSetSize: number }>
            | { ProcessId: number; ParentProcessId: number; WorkingSetSize: number };
          const list = Array.isArray(parsed) ? parsed : [parsed];
          const childrenMap = new Map<number, number[]>();
          const memByPid = new Map<number, number>();

          for (const proc of list) {
            if (!proc || typeof proc.ProcessId !== 'number') continue;
            memByPid.set(proc.ProcessId, Number(proc.WorkingSetSize) || 0);
            const arr = childrenMap.get(proc.ParentProcessId) ?? [];
            arr.push(proc.ProcessId);
            childrenMap.set(proc.ParentProcessId, arr);
          }

          const totals = new Map<number, number>();
          for (const rootPid of rootPids) {
            let bytes = 0;
            const visited = new Set<number>();
            const queue = [rootPid];
            while (queue.length > 0) {
              const cur = queue.shift()!;
              if (visited.has(cur)) continue;
              visited.add(cur);
              bytes += memByPid.get(cur) ?? 0;
              for (const childPid of childrenMap.get(cur) ?? []) {
                if (!visited.has(childPid)) queue.push(childPid);
              }
            }
            totals.set(rootPid, Math.round(bytes / (1024 * 1024)));
          }
          resolve(totals);
        } catch {
          resolve(new Map());
        }
      }
    );
  });
}

export class ProcessManager extends EventEmitter {
  private projects = new Map<string, ProjectState>();
  private handles = new Map<string, RunningHandle>(); // key: `${projectId}::${serviceId}`
  private logs = new Map<string, LogEntry[]>(); // key: `${projectId}::${serviceId}`
  private settings: LauncherSettings;
  private readonly logger?: Pick<AppLogger, 'info' | 'warn' | 'error'>;
  private readonly dataDir?: string;
  private learnedPorts: LearnedPortsMap;
  private logSeq = 1;
  private pollTimer: NodeJS.Timeout | null = null;
  private pollingInFlight = false;

  constructor(
    settings: LauncherSettings,
    enableTelemetryPoll = true,
    logger?: Pick<AppLogger, 'info' | 'warn' | 'error'>,
    dataDir?: string
  ) {
    super();
    this.settings = settings;
    this.logger = logger;
    this.dataDir = dataDir;
    this.learnedPorts = dataDir ? loadLearnedPorts(dataDir) : {};
    if (enableTelemetryPoll) {
      this.pollTimer = setInterval(() => {
        void this.pollTelemetry();
      }, 5000);
      this.pollTimer.unref?.();
    }
  }

  private serviceKey(projectId: string, serviceId: string): string {
    return `${projectId}::${serviceId}`;
  }

  private getLiveService(
    projectId: string,
    serviceId: string
  ): { project: ProjectState; service: ServiceState } | null {
    const project = this.projects.get(projectId);
    if (!project) return null;
    const service = project.services.find((s) => s.id === serviceId);
    if (!service) return null;
    return { project, service };
  }

  private recomputeProjectCounts(project: ProjectState): void {
    project.totalCount = project.services.length;
    project.runningCount = project.services.filter(
      (s) => s.status === 'running' || s.status === 'starting'
    ).length;
  }

  private emitEvent(event: ServerEvent): void {
    this.emit('event', event);
  }

  private pushLog(
    projectId: string,
    serviceId: string,
    serviceName: string,
    stream: 'stdout' | 'stderr' | 'system',
    rawLine: string
  ): void {
    const clean = stripAnsi(rawLine).replace(/\r/g, '').trimEnd();
    if (!clean.trim()) return;

    const entry: LogEntry = {
      id: `log-${this.logSeq++}`,
      projectId,
      serviceId,
      serviceName,
      timestamp: formatTime(),
      stream,
      level: classifyLogLevel(clean, stream),
      message: clean,
    };

    const key = this.serviceKey(projectId, serviceId);
    const buf = this.logs.get(key) ?? [];
    buf.push(entry);
    if (buf.length > MAX_LOGS_PER_SERVICE) {
      buf.splice(0, buf.length - MAX_LOGS_PER_SERVICE);
    }
    this.logs.set(key, buf);
    this.emitEvent({ type: 'log', data: entry });
  }

  public updateSettings(settings: LauncherSettings): void {
    this.settings = settings;
  }

  public emitSnapshot(): void {
    this.emitEvent({ type: 'snapshot', data: this.getSnapshot() });
  }

  private applyLearnedPort(projectPath: string, service: ServiceState): ServiceState {
    const resolved = resolveTargetPort(service, projectPath, this.learnedPorts);
    return {
      ...service,
      expectedPort: resolved.port,
      expectedPortSource: resolved.source,
    };
  }

  private recordLearnedPort(projectPath: string, service: ServiceState, port: number): void {
    if (service.expectedPortSource === 'explicit') return;
    const key = makeLearnedPortKey(projectPath, service.id);
    if (this.learnedPorts[key] !== port) {
      this.learnedPorts = this.dataDir
        ? saveLearnedPort(projectPath, service.id, port, this.dataDir)
        : { ...this.learnedPorts, [key]: port };
    }
    service.expectedPort = port;
    service.expectedPortSource = 'learned';
  }

  public syncDiscoveredProjects(discovered: ProjectState[]): void {
    const nextMap = new Map<string, ProjectState>();

    for (const incoming of discovered) {
      const normalizedServices = incoming.services.map((svc) =>
        this.applyLearnedPort(incoming.path, svc)
      );
      const existing = this.projects.get(incoming.id);
      if (!existing) {
        nextMap.set(incoming.id, { ...incoming, services: normalizedServices });
        continue;
      }

      // Preserve live runtime fields for any running or starting services
      const mergedServices: ServiceState[] = normalizedServices.map((incSvc) => {
        const oldSvc = existing.services.find((s) => s.id === incSvc.id);
        if (oldSvc && this.handles.has(this.serviceKey(incoming.id, incSvc.id))) {
          return {
            ...incSvc,
            status: oldSvc.status,
            pid: oldSvc.pid,
            startedAt: oldSvc.startedAt,
            uptimeSeconds: oldSvc.uptimeSeconds,
            memoryMb: oldSvc.memoryMb,
            detectedPort: oldSvc.detectedPort,
            detectedUrl: oldSvc.detectedUrl,
            lastExitCode: oldSvc.lastExitCode,
            lastError: oldSvc.lastError,
            portConflict: oldSvc.portConflict,
            portDrift: oldSvc.portDrift,
            missingDependency: oldSvc.missingDependency,
            installingDependencies: oldSvc.installingDependencies,
          };
        }
        return incSvc;
      });

      // Keep any actively running services that were temporarily omitted by a discovery scan
      for (const oldSvc of existing.services) {
        if (
          this.handles.has(this.serviceKey(incoming.id, oldSvc.id)) &&
          !mergedServices.some((s) => s.id === oldSvc.id)
        ) {
          mergedServices.push({ ...oldSvc });
        }
      }

      const merged: ProjectState = {
        ...incoming,
        services: mergedServices,
      };
      this.recomputeProjectCounts(merged);
      nextMap.set(merged.id, merged);
    }

    // Keep any currently running projects even if temporarily missing from scan
    for (const [id, existing] of this.projects.entries()) {
      if (!nextMap.has(id) && existing.runningCount > 0) {
        nextMap.set(id, existing);
      }
    }

    this.projects = nextMap;
    this.emitEvent({ type: 'snapshot', data: this.getSnapshot() });
  }

  public getProject(projectId: string): ProjectState | undefined {
    return this.projects.get(projectId);
  }

  public getManagedRootPids(): Map<number, ManagedProcessInfo> {
    const map = new Map<number, ManagedProcessInfo>();
    for (const handle of this.handles.values()) {
      const project = this.projects.get(handle.projectId);
      const service = project?.services.find((s) => s.id === handle.serviceId);
      if (project && service) {
        map.set(handle.pid, {
          projectId: project.id,
          projectName: project.name,
          serviceId: service.id,
          serviceName: service.name,
        });
      }
    }
    return map;
  }

  public getSnapshot(): SnapshotPayload {
    const now = Date.now();
    const list = Array.from(this.projects.values()).map((p) => {
      const services = p.services.map((s) => ({
        ...s,
        uptimeSeconds:
          s.startedAt && (s.status === 'running' || s.status === 'starting')
            ? Math.max(0, Math.floor((now - s.startedAt) / 1000))
            : undefined,
      }));
      return { ...p, services };
    });

    list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

    let totalRunningProjects = 0;
    let totalRunningServices = 0;
    let totalMemoryMb = 0;

    for (const p of list) {
      if (p.runningCount > 0) totalRunningProjects++;
      totalRunningServices += p.runningCount;
      for (const s of p.services) {
        if ((s.status === 'running' || s.status === 'starting') && typeof s.memoryMb === 'number') {
          totalMemoryMb += s.memoryMb;
        }
      }
    }

    return {
      projects: list,
      settings: this.settings,
      availableIdes: getAvailableIdes(),
      totalRunningProjects,
      totalRunningServices,
      totalMemoryMb,
    };
  }

  public getLogs(projectId: string, serviceId?: string): LogEntry[] {
    if (serviceId) {
      return [...(this.logs.get(this.serviceKey(projectId, serviceId)) ?? [])];
    }
    const project = this.projects.get(projectId);
    if (!project) return [];
    const combined: LogEntry[] = [];
    for (const svc of project.services) {
      combined.push(...(this.logs.get(this.serviceKey(projectId, svc.id)) ?? []));
    }
    combined.sort((a, b) => {
      const aNum = Number(a.id.slice(4));
      const bNum = Number(b.id.slice(4));
      return aNum - bNum;
    });
    return combined.slice(-MAX_LOGS_PER_SERVICE);
  }

  public clearLogs(projectId: string, serviceId?: string): void {
    if (serviceId) {
      this.logs.set(this.serviceKey(projectId, serviceId), []);
    } else {
      const project = this.projects.get(projectId);
      if (project) {
        for (const svc of project.services) {
          this.logs.set(this.serviceKey(projectId, svc.id), []);
        }
      }
    }
    this.emitEvent({ type: 'logs-cleared', data: { projectId, serviceId } });
  }

  public async startService(projectId: string, serviceId: string): Promise<ProjectState> {
    const project = this.projects.get(projectId);
    if (!project) throw new Error(`Project not found: ${projectId}`);
    const service = project.services.find((s) => s.id === serviceId);
    if (!service) throw new Error(`Service not found: ${serviceId}`);

    const key = this.serviceKey(projectId, serviceId);
    if (this.handles.has(key)) {
      return project;
    }

    const startedAt = Date.now();
    service.status = 'starting';
    service.startedAt = startedAt;
    service.uptimeSeconds = 0;
    service.memoryMb = undefined;
    service.detectedPort = undefined;
    service.detectedUrl = undefined;
    service.lastError = undefined;
    service.lastExitCode = undefined;
    service.portConflict = undefined;
    service.portDrift = undefined;
    service.missingDependency = undefined;
    service.installingDependencies = undefined;
    this.recomputeProjectCounts(project);
    this.emitEvent({ type: 'project-update', data: this.cloneProject(project) });

    this.pushLog(projectId, serviceId, service.name, 'system', `Starting: ${service.command}`);

    const child = spawn(service.command, {
      shell: true,
      cwd: service.cwd,
      windowsHide: true,
      detached: process.platform !== 'win32',
      env: buildCleanChildEnv(process.env),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const pid = child.pid;
    if (!pid) {
      service.status = 'error';
      service.lastError = 'Failed to spawn process';
      this.logger?.error('process', `Failed to spawn service ${projectId}/${service.name}`);
      this.recomputeProjectCounts(project);
      this.emitEvent({ type: 'project-update', data: this.cloneProject(project) });
      return project;
    }

    service.pid = pid;
    const handle: RunningHandle = {
      child,
      pid,
      projectId,
      serviceId,
      serviceName: service.name,
      command: service.command,
      startedAt,
      stoppingIntentional: false,
      recentLines: [],
    };

    handle.promoteTimer = setTimeout(() => {
      if (this.handles.get(key) !== handle) return;
      const live = this.getLiveService(projectId, serviceId);
      if (live && live.service.status === 'starting') {
        live.service.status = 'running';
        this.recomputeProjectCounts(live.project);
        this.emitEvent({ type: 'project-update', data: this.cloneProject(live.project) });
      }
    }, 1500);
    handle.promoteTimer.unref?.();

    this.handles.set(key, handle);
    this.recomputeProjectCounts(project);
    this.emitEvent({ type: 'project-update', data: this.cloneProject(project) });

    const wireStream = (stream: 'stdout' | 'stderr', dataStream: NodeJS.ReadableStream | null) => {
      if (!dataStream) return;
      let remainder = '';
      dataStream.setEncoding('utf-8');
      dataStream.on('data', (chunk: string) => {
        const text = remainder + chunk;
        const lines = text.split(/\r?\n/);
        remainder = lines.pop() ?? '';
        for (const line of lines) {
          this.handleOutputLine(handle, stream, line);
        }
      });
      dataStream.on('end', () => {
        if (remainder.trim()) {
          this.handleOutputLine(handle, stream, remainder);
          remainder = '';
        }
      });
    };

    wireStream('stdout', child.stdout);
    wireStream('stderr', child.stderr);

    child.on('error', (err) => {
      if (this.handles.get(key) !== handle) return;
      const live = this.getLiveService(projectId, serviceId);
      const serviceName = live?.service.name ?? handle.serviceName;
      if (live) {
        live.service.status = 'error';
        live.service.lastError = err.message;
      }
      this.logger?.error('process', `Service ${projectId}/${serviceName} error`, err);
      this.pushLog(projectId, serviceId, serviceName, 'stderr', `Process error: ${err.message}`);
      this.cleanupHandle(key, handle);
    });

    child.on('exit', (code) => {
      if (handle.promoteTimer) {
        clearTimeout(handle.promoteTimer);
        handle.promoteTimer = undefined;
      }
      if (this.handles.get(key) !== handle) return;
      const live = this.getLiveService(projectId, serviceId);
      const serviceName = live?.service.name ?? handle.serviceName;
      if (live) {
        live.service.lastExitCode = code;
      }
      if (handle.stoppingIntentional || code === 0) {
        if (live) {
          live.service.status = 'stopped';
        }
        this.pushLog(projectId, serviceId, serviceName, 'system', `Stopped (exit ${code ?? 0})`);
      } else {
        const missingDep = live
          ? detectMissingDependency({
              outputLines: handle.recentLines,
              exitCode: code,
              command: handle.command,
              serviceCwd: live.service.cwd,
              projectRoot: live.project.path,
            })
          : null;
        const missingCmd = missingDep
          ? null
          : detectMissingCommand(handle.recentLines, code, handle.command);
        const hint = missingDep
          ? `${missingDep.reason}${missingDep.installCommand ? ` — run "${missingDep.installCommand}" or click Install & Retry.` : '.'}`
          : missingCmd
            ? formatMissingCommandHint(missingCmd)
            : null;

        if (live) {
          live.service.status = 'error';
          if (missingDep) {
            live.service.missingDependency = missingDep;
          }
          live.service.lastError = missingDep?.reason ?? hint ?? `Exited with code ${code ?? 'unknown'}`;
        }
        const reason = missingDep?.reason ?? hint ?? `Exited with code ${code ?? 'unknown'}`;
        this.logger?.warn('process', `Service ${projectId}/${serviceName} exited (${code ?? 'unknown'}): ${reason}`);
        this.pushLog(
          projectId,
          serviceId,
          serviceName,
          'stderr',
          `Process exited with code ${code ?? 'unknown'}`
        );
        if (hint && !handle.missingCommandHintEmitted) {
          handle.missingCommandHintEmitted = true;
          this.pushLog(projectId, serviceId, serviceName, 'system', `Hint: ${hint}`);
        }
      }
      this.cleanupHandle(key, handle);
    });

    return this.cloneProject(project);
  }

  public async installDependenciesAndRetry(
    projectId: string,
    serviceId: string
  ): Promise<ProjectState> {
    const project = this.projects.get(projectId);
    if (!project) throw new Error(`Project not found: ${projectId}`);
    const service = project.services.find((s) => s.id === serviceId);
    if (!service) throw new Error(`Service not found: ${serviceId}`);

    const dep = service.missingDependency;
    if (!dep?.installCommand) {
      throw new Error(`No automatic install command detected for "${service.name}"`);
    }

    const key = this.serviceKey(projectId, serviceId);
    if (this.handles.has(key)) {
      if (service.installingDependencies) {
        throw new Error(`Service "${service.name}" is already installing dependencies`);
      }
      // Stop running server (e.g., Vite still alive while reporting unresolved imports) before installing
      await this.stopService(projectId, serviceId);
    }

    const startedAt = Date.now();
    service.status = 'starting';
    service.installingDependencies = true;
    service.startedAt = startedAt;
    service.uptimeSeconds = 0;
    service.memoryMb = undefined;
    service.detectedPort = undefined;
    service.detectedUrl = undefined;
    service.lastError = undefined;
    service.lastExitCode = undefined;
    service.portConflict = undefined;
    service.portDrift = undefined;
    service.missingDependency = undefined;
    this.recomputeProjectCounts(project);
    this.emitEvent({ type: 'project-update', data: this.cloneProject(project) });

    this.pushLog(
      projectId,
      serviceId,
      service.name,
      'system',
      `Installing dependencies: ${dep.installCommand}`
    );

    const child = spawn(dep.installCommand, {
      shell: true,
      cwd: dep.installCwd || service.cwd,
      windowsHide: true,
      detached: process.platform !== 'win32',
      env: buildCleanChildEnv(process.env),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const pid = child.pid;
    if (!pid) {
      service.status = 'error';
      service.installingDependencies = undefined;
      service.missingDependency = dep;
      service.lastError = 'Failed to start dependency installer';
      this.recomputeProjectCounts(project);
      this.emitEvent({ type: 'project-update', data: this.cloneProject(project) });
      return this.cloneProject(project);
    }

    service.pid = pid;
    const handle: RunningHandle = {
      child,
      pid,
      projectId,
      serviceId,
      serviceName: service.name,
      command: dep.installCommand,
      startedAt,
      stoppingIntentional: false,
      recentLines: [],
    };
    this.handles.set(key, handle);
    this.recomputeProjectCounts(project);
    this.emitEvent({ type: 'project-update', data: this.cloneProject(project) });

    const wireInstallStream = (
      stream: 'stdout' | 'stderr',
      dataStream: NodeJS.ReadableStream | null
    ) => {
      if (!dataStream) return;
      let remainder = '';
      dataStream.setEncoding('utf-8');
      dataStream.on('data', (chunk: string) => {
        const text = remainder + chunk;
        const lines = text.split(/\r?\n/);
        remainder = lines.pop() ?? '';
        for (const line of lines) {
          const clean = stripAnsi(line).trim();
          if (clean) {
            handle.recentLines.push(clean);
            if (handle.recentLines.length > 15) handle.recentLines.shift();
            this.pushLog(projectId, serviceId, handle.serviceName, stream, line);
          }
        }
      });
      dataStream.on('end', () => {
        if (remainder.trim()) {
          this.pushLog(projectId, serviceId, handle.serviceName, stream, remainder);
          remainder = '';
        }
      });
    };

    wireInstallStream('stdout', child.stdout);
    wireInstallStream('stderr', child.stderr);

    child.on('error', (err) => {
      if (this.handles.get(key) !== handle) return;
      const live = this.getLiveService(projectId, serviceId);
      if (live) {
        live.service.status = 'error';
        live.service.installingDependencies = undefined;
        live.service.missingDependency = dep;
        live.service.lastError = `Install error: ${err.message}`;
      }
      this.pushLog(projectId, serviceId, handle.serviceName, 'stderr', `Install error: ${err.message}`);
      this.cleanupHandle(key, handle);
    });

    child.on('exit', (code) => {
      if (this.handles.get(key) !== handle) return;
      const live = this.getLiveService(projectId, serviceId);
      const serviceName = live?.service.name ?? handle.serviceName;

      if (handle.stoppingIntentional) {
        if (live) {
          live.service.status = 'stopped';
          live.service.installingDependencies = undefined;
          live.service.missingDependency = dep;
        }
        this.pushLog(projectId, serviceId, serviceName, 'system', 'Dependency install cancelled');
        this.cleanupHandle(key, handle);
        return;
      }

      if (code === 0) {
        // Refresh Python executable if a new .venv was just created by the installer
        if (live && dep.ecosystem === 'python') {
          const refreshedPy = findPythonExecutable(live.service.cwd, live.project.path);
          if (refreshedPy !== 'python' && refreshedPy !== 'python3') {
            live.service.command = live.service.command.replace(/^(?:python3?|py)\b/i, refreshedPy);
          }
        }
        if (live) {
          live.service.status = 'stopped';
          live.service.installingDependencies = undefined;
          live.service.missingDependency = undefined;
        }
        this.pushLog(
          projectId,
          serviceId,
          serviceName,
          'system',
          `Dependencies installed successfully. Retrying ${serviceName}...`
        );
        this.cleanupHandle(key, handle);
        void this.startService(projectId, serviceId).catch((err) => {
          this.pushLog(
            projectId,
            serviceId,
            serviceName,
            'stderr',
            `Retry failed: ${err instanceof Error ? err.message : String(err)}`
          );
        });
        return;
      }

      if (live) {
        live.service.status = 'error';
        live.service.installingDependencies = undefined;
        live.service.missingDependency = dep;
        live.service.lastExitCode = code;
        live.service.lastError = `Dependency install failed (exit ${code ?? 'unknown'})`;
      }
      this.logger?.error(
        'deps',
        `Dependency install failed for ${projectId}/${serviceName} (exit ${code ?? 'unknown'})`
      );
      this.pushLog(
        projectId,
        serviceId,
        serviceName,
        'stderr',
        `Dependency install failed with code ${code ?? 'unknown'}`
      );
      this.cleanupHandle(key, handle);
    });

    return this.cloneProject(project);
  }

  private handleOutputLine(
    handle: RunningHandle,
    stream: 'stdout' | 'stderr',
    rawLine: string
  ): void {
    const clean = stripAnsi(rawLine).trim();
    if (!clean) return;
    handle.recentLines.push(clean);
    if (handle.recentLines.length > 15) {
      handle.recentLines.shift();
    }
    const live = this.getLiveService(handle.projectId, handle.serviceId);
    const serviceName = live?.service.name ?? handle.serviceName;
    this.pushLog(handle.projectId, handle.serviceId, serviceName, stream, rawLine);

    if (!handle.stoppingIntentional && !handle.missingCommandHintEmitted && live) {
      const missingDep = detectMissingDependency({
        outputLines: handle.recentLines,
        exitCode: null,
        command: handle.command,
        serviceCwd: live.service.cwd,
        projectRoot: live.project.path,
      });
      if (missingDep) {
        handle.missingCommandHintEmitted = true;
        live.service.missingDependency = missingDep;
        live.service.lastError = missingDep.reason;
        const depHint = `${missingDep.reason}${missingDep.installCommand ? ` — run "${missingDep.installCommand}" or click Install & Retry.` : '.'}`;
        this.pushLog(handle.projectId, handle.serviceId, serviceName, 'system', `Hint: ${depHint}`);
        this.emitEvent({ type: 'project-update', data: this.cloneProject(live.project) });
      } else {
        const missingCmd = detectMissingCommand([clean], null);
        if (missingCmd) {
          const hint = formatMissingCommandHint(missingCmd);
          handle.missingCommandHintEmitted = true;
          live.service.lastError = hint;
          this.pushLog(handle.projectId, handle.serviceId, serviceName, 'system', `Hint: ${hint}`);
          this.emitEvent({ type: 'project-update', data: this.cloneProject(live.project) });
        }
      }
    }

    const key = this.serviceKey(handle.projectId, handle.serviceId);
    if (handle.stoppingIntentional || this.handles.get(key) !== handle || !live) return;

    const { project, service } = live;

    const driftSignal = extractPortDriftFromLine(clean);
    if (driftSignal) {
      handle.driftedFromPort = driftSignal.fromPort;
      if (driftSignal.toPort && driftSignal.toPort !== driftSignal.fromPort) {
        this.attachPortDrift(handle, project, service, driftSignal.fromPort, driftSignal.toPort);
      }
    }

    const conflictPort = driftSignal ? null : extractConflictPortFromLine(clean);
    if (conflictPort !== null) {
      service.portConflict = { port: conflictPort };
      this.logger?.warn(
        'ports',
        `Port conflict on :${conflictPort} while starting ${handle.projectId}/${serviceName}`
      );
      this.emitEvent({ type: 'project-update', data: this.cloneProject(project) });
      void findProcessOnPort(conflictPort, this.getManagedRootPids()).then((info) => {
        const current = this.getLiveService(handle.projectId, handle.serviceId);
        if (info && current && current.service.portConflict?.port === conflictPort) {
          current.service.portConflict = info;
          this.emitEvent({ type: 'project-update', data: this.cloneProject(current.project) });
        }
      });
    }

    const detected = detectUrlFromLine(clean);
    let changed = false;
    if (detected && (service.detectedPort !== detected.port || service.detectedUrl !== detected.url)) {
      service.detectedPort = detected.port;
      service.detectedUrl = detected.url;
      changed = true;
      this.evaluateDetectedPort(handle, project, service, detected.port);
    }
    if (service.status === 'starting' && detected) {
      if (handle.promoteTimer) {
        clearTimeout(handle.promoteTimer);
        handle.promoteTimer = undefined;
      }
      service.status = 'running';
      changed = true;
    }
    if (changed) {
      this.recomputeProjectCounts(project);
      this.emitEvent({ type: 'project-update', data: this.cloneProject(project) });
    }
  }

  private findManagedHolderForPort(
    port: number,
    excludeProjectId?: string,
    excludeServiceId?: string
  ): Extract<PreflightPortConflict['holder'], { kind: 'managed' }> | null {
    for (const handle of this.handles.values()) {
      if (excludeProjectId && handle.projectId === excludeProjectId) {
        if (!excludeServiceId || handle.serviceId === excludeServiceId) {
          continue;
        }
      }
      const live = this.getLiveService(handle.projectId, handle.serviceId);
      if (!live) continue;
      const { project, service } = live;
      if (service.status !== 'running' && service.status !== 'starting') continue;
      const activePort = service.detectedPort ?? service.expectedPort;
      if (activePort === port) {
        return {
          kind: 'managed',
          projectId: project.id,
          projectName: project.name,
          serviceId: service.id,
          serviceName: service.name,
        };
      }
    }
    return null;
  }

  private attachPortDrift(
    handle: RunningHandle,
    project: ProjectState,
    service: ServiceState,
    expectedPort: number,
    actualPort: number
  ): void {
    const managedHolder = this.findManagedHolderForPort(
      expectedPort,
      handle.projectId,
      handle.serviceId
    );
    const drift: PortDrift = managedHolder
      ? {
          expectedPort,
          actualPort,
          holderProjectId: managedHolder.projectId,
          holderProjectName: managedHolder.projectName,
          holderServiceId: managedHolder.serviceId,
          holderServiceName: managedHolder.serviceName,
        }
      : {
          expectedPort,
          actualPort,
        };

    service.portDrift = drift;
    this.logger?.warn(
      'ports',
      `Port drift on ${handle.projectId}/${service.name}: expected :${expectedPort}, bound :${actualPort}` +
        (managedHolder ? ` (held by ${managedHolder.projectName})` : '')
    );

    if (!managedHolder) {
      const key = this.serviceKey(handle.projectId, handle.serviceId);
      void findProcessOnPort(expectedPort, this.getManagedRootPids()).then((info) => {
        if (this.handles.get(key) !== handle) return;
        const current = this.getLiveService(handle.projectId, handle.serviceId);
        if (!current || !current.service.portDrift || current.service.portDrift.expectedPort !== expectedPort) {
          return;
        }
        if (info?.projectId && info.projectName) {
          current.service.portDrift = {
            ...current.service.portDrift,
            holderProjectId: info.projectId,
            holderProjectName: info.projectName,
            holderServiceId: info.serviceId,
            holderServiceName: info.serviceName,
          };
          this.emitEvent({ type: 'project-update', data: this.cloneProject(current.project) });
        } else if (info?.pid) {
          current.service.portDrift = {
            ...current.service.portDrift,
            holderPid: info.pid,
            holderProcessName: info.processName,
          };
          this.emitEvent({ type: 'project-update', data: this.cloneProject(current.project) });
        }
      });
    }
  }

  private evaluateDetectedPort(
    handle: RunningHandle,
    project: ProjectState,
    service: ServiceState,
    detectedPort: number
  ): void {
    const baselinePort = handle.driftedFromPort ?? service.expectedPort;

    // 1. Bound cleanly to the expected port (or no prior port expectation)
    if (!baselinePort || detectedPort === baselinePort) {
      service.portDrift = undefined;
      this.recordLearnedPort(project.path, service, detectedPort);
      return;
    }

    // 2. Explicit framework port-shift log line was observed
    if (handle.driftedFromPort !== undefined) {
      this.attachPortDrift(handle, project, service, baselinePort, detectedPort);
      return;
    }

    // 3. No drift log line, but another RunRack-managed service holds baselinePort
    const managedHolder = this.findManagedHolderForPort(
      baselinePort,
      handle.projectId,
      handle.serviceId
    );
    if (managedHolder) {
      this.attachPortDrift(handle, project, service, baselinePort, detectedPort);
      return;
    }

    // 4. Check whether an external OS process holds baselinePort before deciding drift vs custom config port
    const key = this.serviceKey(handle.projectId, handle.serviceId);
    void isPortOccupiedTcp(baselinePort).then((occupied) => {
      if (this.handles.get(key) !== handle) return;
      const current = this.getLiveService(handle.projectId, handle.serviceId);
      if (!current || current.service.detectedPort !== detectedPort) return;
      if (occupied) {
        this.attachPortDrift(handle, current.project, current.service, baselinePort, detectedPort);
        this.emitEvent({ type: 'project-update', data: this.cloneProject(current.project) });
      } else {
        // Nothing occupies the default port and no shift log occurred -> real configured port (e.g. vite.config.ts)
        current.service.portDrift = undefined;
        this.recordLearnedPort(current.project.path, current.service, detectedPort);
        this.emitEvent({ type: 'project-update', data: this.cloneProject(current.project) });
      }
    });
  }

  private refreshDriftedHoldersAfterStop(stoppedProjectId: string, stoppedServiceId: string): void {
    for (const project of this.projects.values()) {
      let updated = false;
      for (const svc of project.services) {
        if (!svc.portDrift) continue;
        const matchedHolder =
          svc.portDrift.holderProjectId === stoppedProjectId &&
          (!svc.portDrift.holderServiceId || svc.portDrift.holderServiceId === stoppedServiceId);
        if (!matchedHolder) continue;

        const nextHolder = this.findManagedHolderForPort(
          svc.portDrift.expectedPort,
          project.id,
          svc.id
        );
        svc.portDrift = nextHolder
          ? {
              expectedPort: svc.portDrift.expectedPort,
              actualPort: svc.portDrift.actualPort,
              holderProjectId: nextHolder.projectId,
              holderProjectName: nextHolder.projectName,
              holderServiceId: nextHolder.serviceId,
              holderServiceName: nextHolder.serviceName,
            }
          : {
              expectedPort: svc.portDrift.expectedPort,
              actualPort: svc.portDrift.actualPort,
            };
        updated = true;
      }
      if (updated) {
        this.emitEvent({ type: 'project-update', data: this.cloneProject(project) });
      }
    }
  }

  private cleanupHandle(key: string, handle: RunningHandle): void {
    if (handle.promoteTimer) {
      clearTimeout(handle.promoteTimer);
      handle.promoteTimer = undefined;
    }
    if (this.handles.get(key) === handle) {
      this.handles.delete(key);
    }
    const live = this.getLiveService(handle.projectId, handle.serviceId);
    if (live) {
      live.service.pid = undefined;
      live.service.startedAt = undefined;
      live.service.uptimeSeconds = undefined;
      live.service.memoryMb = undefined;
      live.service.detectedPort = undefined;
      live.service.detectedUrl = undefined;
      live.service.portDrift = undefined;
      live.service.installingDependencies = undefined;
      this.recomputeProjectCounts(live.project);
      this.emitEvent({ type: 'project-update', data: this.cloneProject(live.project) });
    }
    this.refreshDriftedHoldersAfterStop(handle.projectId, handle.serviceId);
  }

  public async stopService(projectId: string, serviceId: string): Promise<ProjectState> {
    const project = this.projects.get(projectId);
    if (!project) throw new Error(`Project not found: ${projectId}`);
    const service = project.services.find((s) => s.id === serviceId);
    if (!service) throw new Error(`Service not found: ${serviceId}`);

    const key = this.serviceKey(projectId, serviceId);
    const handle = this.handles.get(key);
    if (!handle) {
      service.status = 'stopped';
      service.lastError = undefined;
      this.recomputeProjectCounts(project);
      this.emitEvent({ type: 'project-update', data: this.cloneProject(project) });
      return this.cloneProject(project);
    }

    handle.stoppingIntentional = true;
    if (handle.promoteTimer) clearTimeout(handle.promoteTimer);
    service.status = 'stopping';
    this.emitEvent({ type: 'project-update', data: this.cloneProject(project) });

    const exitPromise = new Promise<void>((resolve) => {
      if (handle.child.exitCode !== null || handle.child.killed) {
        resolve();
        return;
      }
      const timeout = setTimeout(resolve, 4000);
      timeout.unref?.();
      handle.child.once('exit', () => {
        clearTimeout(timeout);
        resolve();
      });
    });

    await killProcessTreeWindows(handle.pid);
    await exitPromise;

    if (this.handles.get(key) === handle) {
      const live = this.getLiveService(projectId, serviceId);
      if (live) {
        live.service.status = 'stopped';
      }
      this.cleanupHandle(key, handle);
    }

    return this.cloneProject(this.projects.get(projectId) ?? project);
  }

  public async preflightCheck(
    projectId: string,
    serviceId?: string
  ): Promise<PreflightCheckResult> {
    const project = this.projects.get(projectId);
    if (!project) throw new Error(`Project not found: ${projectId}`);

    let targetServices: ServiceState[];
    let targetServiceName: string | undefined;
    if (serviceId) {
      const svc = project.services.find((s) => s.id === serviceId);
      if (!svc) throw new Error(`Service not found: ${serviceId}`);
      targetServiceName = svc.name;
      targetServices = this.handles.has(this.serviceKey(projectId, svc.id)) ? [] : [svc];
    } else {
      targetServices = project.services.filter(
        (svc) => !this.handles.has(this.serviceKey(projectId, svc.id))
      );
    }

    const conflicts: PreflightPortConflict[] = [];
    const externalChecks: Array<{ service: ServiceState; port: number }> = [];

    for (const svc of targetServices) {
      const port = svc.expectedPort;
      if (!port) continue;

      const managedHolder = this.findManagedHolderForPort(port, projectId);
      if (managedHolder) {
        conflicts.push({
          port,
          targetServiceId: svc.id,
          targetServiceName: svc.name,
          holder: managedHolder,
        });
      } else {
        externalChecks.push({ service: svc, port });
      }
    }

    if (externalChecks.length > 0) {
      const uniquePorts = Array.from(new Set(externalChecks.map((c) => c.port)));
      const probeResults = await Promise.all(
        uniquePorts.map(async (port) => ({ port, occupied: await isPortOccupiedTcp(port) }))
      );
      const occupiedPorts = new Set(
        probeResults.filter((r) => r.occupied).map((r) => r.port)
      );

      if (occupiedPorts.size > 0) {
        const listening = await scanListeningPorts(this.getManagedRootPids(), new Set([process.pid]));
        for (const { service, port } of externalChecks) {
          if (!occupiedPorts.has(port)) continue;
          const match = listening.find((entry) => entry.port === port);
          if (match?.managedByLauncher && match.projectId && match.projectName) {
            if (match.projectId === projectId && (!serviceId || match.serviceId === service.id)) {
              continue;
            }
            conflicts.push({
              port,
              targetServiceId: service.id,
              targetServiceName: service.name,
              holder: {
                kind: 'managed',
                projectId: match.projectId,
                projectName: match.projectName,
                serviceId: match.serviceId ?? service.id,
                serviceName: match.serviceName ?? 'server',
              },
            });
          } else {
            conflicts.push({
              port,
              targetServiceId: service.id,
              targetServiceName: service.name,
              holder: {
                kind: 'external',
                pid: match?.pid ?? 0,
                processName: match?.processName ?? 'external process',
              },
            });
          }
        }
      }
    }

    return {
      projectId: project.id,
      projectName: project.name,
      serviceId,
      serviceName: targetServiceName,
      conflicts,
    };
  }

  private async resolvePreflightConflicts(
    conflicts: PreflightPortConflict[],
    options: { stopManaged: boolean; killExternal: boolean }
  ): Promise<{ stoppedProjects: Array<{ id: string; name: string }>; killedPids: number[] }> {
    const stoppedProjects: Array<{ id: string; name: string }> = [];
    const killedPids: number[] = [];

    if (options.stopManaged) {
      const seenProjects = new Map<string, string>();
      for (const c of conflicts) {
        if (c.holder.kind === 'managed' && !seenProjects.has(c.holder.projectId)) {
          seenProjects.set(c.holder.projectId, c.holder.projectName);
        }
      }
      for (const [holderProjectId, holderProjectName] of seenProjects.entries()) {
        await this.stopProject(holderProjectId);
        stoppedProjects.push({ id: holderProjectId, name: holderProjectName });
      }
    }

    if (options.killExternal) {
      const seenPids = new Set<number>();
      for (const c of conflicts) {
        if (c.holder.kind === 'external' && c.holder.pid > 0 && !seenPids.has(c.holder.pid)) {
          seenPids.add(c.holder.pid);
          await killPortProcess(c.holder.pid);
          killedPids.push(c.holder.pid);
        }
      }
    }

    return { stoppedProjects, killedPids };
  }

  public async startServiceWithOptions(
    projectId: string,
    serviceId: string,
    conflictAction?: StartConflictAction
  ): Promise<{ project: ProjectState; stoppedProjects: Array<{ id: string; name: string }> }> {
    let stoppedProjects: Array<{ id: string; name: string }> = [];
    const effectivePolicy = this.settings.portConflictPolicy ?? 'ask';

    if (conflictAction === 'stop-conflicting') {
      const preflight = await this.preflightCheck(projectId, serviceId);
      const res = await this.resolvePreflightConflicts(preflight.conflicts, {
        stopManaged: true,
        killExternal: true,
      });
      stoppedProjects = res.stoppedProjects;
    } else if (!conflictAction && effectivePolicy === 'auto-stop') {
      const preflight = await this.preflightCheck(projectId, serviceId);
      const res = await this.resolvePreflightConflicts(preflight.conflicts, {
        stopManaged: true,
        killExternal: false,
      });
      stoppedProjects = res.stoppedProjects;
    }

    const project = await this.startService(projectId, serviceId);
    return { project, stoppedProjects };
  }

  public async startProjectWithOptions(
    projectId: string,
    conflictAction?: StartConflictAction
  ): Promise<{ project: ProjectState; stoppedProjects: Array<{ id: string; name: string }> }> {
    let stoppedProjects: Array<{ id: string; name: string }> = [];
    const effectivePolicy = this.settings.portConflictPolicy ?? 'ask';

    if (conflictAction === 'stop-conflicting') {
      const preflight = await this.preflightCheck(projectId);
      const res = await this.resolvePreflightConflicts(preflight.conflicts, {
        stopManaged: true,
        killExternal: true,
      });
      stoppedProjects = res.stoppedProjects;
    } else if (!conflictAction && effectivePolicy === 'auto-stop') {
      const preflight = await this.preflightCheck(projectId);
      const res = await this.resolvePreflightConflicts(preflight.conflicts, {
        stopManaged: true,
        killExternal: false,
      });
      stoppedProjects = res.stoppedProjects;
    }

    const project = await this.startProject(projectId);
    return { project, stoppedProjects };
  }

  public async reclaimServicePort(
    projectId: string,
    serviceId: string
  ): Promise<{ project: ProjectState; stoppedProjectName?: string }> {
    const project = this.projects.get(projectId);
    if (!project) throw new Error(`Project not found: ${projectId}`);
    const service = project.services.find((s) => s.id === serviceId);
    if (!service) throw new Error(`Service not found: ${serviceId}`);

    const drift = service.portDrift;
    if (!drift) {
      throw new Error(`Service "${service.name}" is not experiencing port drift`);
    }

    const targetPort = drift.expectedPort;
    let stoppedProjectName: string | undefined;

    // 1. Check live managed holder first (falls back to recorded holderProjectId if still running)
    const managedHolder = this.findManagedHolderForPort(targetPort, projectId, serviceId);
    const holderProjectId = managedHolder?.projectId ?? drift.holderProjectId;
    if (holderProjectId) {
      const holderProject = this.projects.get(holderProjectId);
      if (holderProject && holderProject.runningCount > 0) {
        stoppedProjectName = holderProject.name;
        await this.stopProject(holderProjectId);
      }
    } else {
      // 2. Check external process holding targetPort
      const externalPid =
        drift.holderPid ??
        (await findProcessOnPort(targetPort, this.getManagedRootPids()))?.pid;
      if (externalPid && externalPid > 0) {
        await killPortProcess(externalPid);
      }
    }

    const updated = await this.restartService(projectId, serviceId);
    return { project: updated, stoppedProjectName };
  }

  public async restartService(projectId: string, serviceId: string): Promise<ProjectState> {
    await this.stopService(projectId, serviceId);
    return this.startService(projectId, serviceId);
  }

  public async startProject(projectId: string): Promise<ProjectState> {
    const project = this.projects.get(projectId);
    if (!project) throw new Error(`Project not found: ${projectId}`);
    for (const svc of project.services) {
      await this.startService(projectId, svc.id);
    }
    return this.cloneProject(this.projects.get(projectId) ?? project);
  }

  public async stopProject(projectId: string): Promise<ProjectState> {
    const project = this.projects.get(projectId);
    if (!project) throw new Error(`Project not found: ${projectId}`);
    await Promise.all(project.services.map((svc) => this.stopService(projectId, svc.id)));
    return this.cloneProject(this.projects.get(projectId) ?? project);
  }

  public async restartProject(projectId: string): Promise<ProjectState> {
    await this.stopProject(projectId);
    return this.startProject(projectId);
  }

  public async stopAll(): Promise<SnapshotPayload> {
    const activeHandles = Array.from(this.handles.values());
    await Promise.all(
      activeHandles.map((h) => this.stopService(h.projectId, h.serviceId))
    );
    return this.getSnapshot();
  }

  private async pollTelemetry(): Promise<void> {
    if (this.pollingInFlight || this.handles.size === 0) return;
    this.pollingInFlight = true;
    try {
      const handlesList = Array.from(this.handles.values());
      const pids = handlesList.map((h) => h.pid);
      const memMap = await queryProcessTreeMemoryMb(pids);
      const now = Date.now();
      const updatedProjects = new Set<string>();

      for (const handle of handlesList) {
        if (this.handles.get(this.serviceKey(handle.projectId, handle.serviceId)) !== handle) {
          continue;
        }
        const project = this.projects.get(handle.projectId);
        const service = project?.services.find((s) => s.id === handle.serviceId);
        if (!project || !service) continue;
        service.uptimeSeconds = Math.max(0, Math.floor((now - handle.startedAt) / 1000));
        const mb = memMap.get(handle.pid);
        if (typeof mb === 'number' && mb > 0) {
          service.memoryMb = mb;
        }
        updatedProjects.add(project.id);
      }

      for (const projectId of updatedProjects) {
        const project = this.projects.get(projectId);
        if (project) {
          this.emitEvent({ type: 'project-update', data: this.cloneProject(project) });
        }
      }
    } finally {
      this.pollingInFlight = false;
    }
  }

  private cloneProject(project: ProjectState): ProjectState {
    const now = Date.now();
    return {
      ...project,
      services: project.services.map((s) => ({
        ...s,
        uptimeSeconds:
          s.startedAt && (s.status === 'running' || s.status === 'starting')
            ? Math.max(0, Math.floor((now - s.startedAt) / 1000))
            : undefined,
      })),
    };
  }

  public async shutdown(): Promise<void> {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    await this.stopAll();
  }
}
