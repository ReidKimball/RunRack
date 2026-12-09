import { execFile } from 'node:child_process';
import net from 'node:net';
import type { ListeningPort, PortConflict } from '../../shared/types.js';

export interface ManagedProcessInfo {
  projectId: string;
  projectName: string;
  serviceId: string;
  serviceName: string;
}

interface RawProcInfo {
  pid: number;
  parentPid: number;
  name: string;
  commandLine?: string;
}

function execAsync(
  file: string,
  args: string[],
  timeout = 5000
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { windowsHide: true, timeout, maxBuffer: 6 * 1024 * 1024 },
      (_err, stdout, stderr) => {
        resolve({ stdout: stdout ?? '', stderr: stderr ?? '' });
      }
    );
  });
}

async function queryWindowsProcesses(): Promise<Map<number, RawProcInfo>> {
  const map = new Map<number, RawProcInfo>();
  const psScript =
    'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress';
  const { stdout } = await execAsync('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    psScript,
  ]);
  if (!stdout.trim()) return map;
  try {
    const parsed = JSON.parse(stdout) as
      | Array<{ ProcessId: number; ParentProcessId: number; Name?: string; CommandLine?: string }>
      | { ProcessId: number; ParentProcessId: number; Name?: string; CommandLine?: string };
    const list = Array.isArray(parsed) ? parsed : [parsed];
    for (const item of list) {
      if (!item || typeof item.ProcessId !== 'number') continue;
      map.set(item.ProcessId, {
        pid: item.ProcessId,
        parentPid: item.ParentProcessId,
        name: item.Name ?? 'unknown',
        commandLine: item.CommandLine ?? undefined,
      });
    }
  } catch {
    // ignore parse failure
  }
  return map;
}

function findManagedOwner(
  pid: number,
  procMap: Map<number, RawProcInfo>,
  managedRootPids: Map<number, ManagedProcessInfo>
): ManagedProcessInfo | undefined {
  let cur: number | undefined = pid;
  const seen = new Set<number>();
  while (typeof cur === 'number' && !seen.has(cur)) {
    seen.add(cur);
    const direct = managedRootPids.get(cur);
    if (direct) return direct;
    cur = procMap.get(cur)?.parentPid;
  }
  return undefined;
}

export function parseNetstatListening(stdout: string): Array<{ port: number; pid: number }> {
  const results: Array<{ port: number; pid: number }> = [];
  const seen = new Set<string>();
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('TCP')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 5) continue;
    const state = parts[3].toUpperCase();
    if (state !== 'LISTENING') continue;
    const localAddr = parts[1];
    const pid = Number(parts[4]);
    const colonIdx = localAddr.lastIndexOf(':');
    if (colonIdx === -1) continue;
    const port = Number(localAddr.slice(colonIdx + 1));
    if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
    if (!Number.isInteger(pid) || pid <= 4) continue;
    const key = `${port}:${pid}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({ port, pid });
  }
  return results;
}

export async function scanListeningPorts(
  managedRootPids: Map<number, ManagedProcessInfo> = new Map(),
  excludePids: Set<number> = new Set([process.pid])
): Promise<ListeningPort[]> {
  if (process.platform === 'win32') {
    const [{ stdout: netstatOut }, procMap] = await Promise.all([
      execAsync('netstat.exe', ['-ano', '-p', 'tcp']),
      queryWindowsProcesses(),
    ]);

    const entries = parseNetstatListening(netstatOut);
    const ports: ListeningPort[] = [];

    for (const { port, pid } of entries) {
      if (excludePids.has(pid)) continue;
      // Ignore ephemeral Windows RPC/system high ports (>= 49152) unless managed by launcher
      const managed = findManagedOwner(pid, procMap, managedRootPids);
      if (port >= 49152 && !managed) continue;
      // Skip common Windows system services on low ports (< 1024) unless managed
      if (port < 1024 && !managed) continue;

      const proc = procMap.get(pid);
      const name = proc?.name ?? 'unknown';
      if (
        !managed &&
        ['svchost.exe', 'System', 'lsass.exe', 'services.exe', 'wininit.exe'].includes(name)
      ) {
        continue;
      }

      ports.push({
        port,
        pid,
        processName: name,
        commandLine: proc?.commandLine,
        managedByLauncher: Boolean(managed),
        projectId: managed?.projectId,
        projectName: managed?.projectName,
        serviceId: managed?.serviceId,
        serviceName: managed?.serviceName,
      });
    }

    ports.sort((a, b) => a.port - b.port);
    return ports;
  }

  // macOS / Linux fallback via lsof
  const { stdout } = await execAsync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN']);
  const ports: ListeningPort[] = [];
  const seen = new Set<string>();
  for (const line of stdout.split(/\r?\n/).slice(1)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 9) continue;
    const processName = parts[0];
    const pid = Number(parts[1]);
    if (!Number.isInteger(pid) || excludePids.has(pid)) continue;
    const nameField = parts[8];
    const match = nameField.match(/:(\d+)$/);
    if (!match) continue;
    const port = Number(match[1]);
    if (port < 1024 || port >= 49152) continue;
    const key = `${port}:${pid}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const managed = managedRootPids.get(pid);
    ports.push({
      port,
      pid,
      processName,
      managedByLauncher: Boolean(managed),
      projectId: managed?.projectId,
      projectName: managed?.projectName,
      serviceId: managed?.serviceId,
      serviceName: managed?.serviceName,
    });
  }
  ports.sort((a, b) => a.port - b.port);
  return ports;
}

function probeSingleHost(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (occupied: boolean) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      resolve(occupied);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

/**
 * Fast, cross-platform TCP loopback probe (IPv4 + IPv6) to check whether a port
 * has an active listener before running heavier OS process scanners.
 */
export async function isPortOccupiedTcp(port: number, timeoutMs = 180): Promise<boolean> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  const [v4, v6] = await Promise.all([
    probeSingleHost('127.0.0.1', port, timeoutMs),
    probeSingleHost('::1', port, timeoutMs),
  ]);
  return v4 || v6;
}

export async function findProcessOnPort(
  port: number,
  managedRootPids: Map<number, ManagedProcessInfo> = new Map()
): Promise<PortConflict | null> {
  const all = await scanListeningPorts(managedRootPids, new Set([process.pid]));
  const match = all.find((p) => p.port === port);
  if (!match) return { port };
  return {
    port,
    pid: match.pid,
    processName: match.processName,
    projectId: match.projectId,
    projectName: match.projectName,
    serviceId: match.serviceId,
    serviceName: match.serviceName,
  };
}

/**
 * Detects framework port-shift log lines such as:
 * - Vite: "Port 5173 is in use, trying another one..."
 * - Next.js: "Port 3000 is in use, trying 3001 instead."
 * - Next.js 15+: "Port 3000 is in use by process 1234, using available port 3001 instead."
 * - Generic: "Port 4321 is busy, trying 4322" / "Port 8080 is already in use, using 8081"
 */
export function extractPortDriftFromLine(line: string): { fromPort: number; toPort?: number } | null {
  const clean = line.trim();
  if (!clean) return null;

  const isValid = (n: number) => Number.isInteger(n) && n >= 80 && n <= 65535;

  // Pattern 1: "Port <from> is (already) in use ... trying/using (available port) <to>"
  const explicitShift = clean.match(
    /\bport\s+(\d{2,5})\s+(?:is\s+)?(?:already\s+)?(?:in\s+use|busy|taken|unavailable)\b[^]*?(?:trying|using|switching\s+to|fallback\s+to)\s+(?:available\s+port\s+|port\s+)?(\d{2,5})\b/i
  );
  if (explicitShift) {
    const fromPort = Number(explicitShift[1]);
    const toPort = Number(explicitShift[2]);
    if (isValid(fromPort) && isValid(toPort) && fromPort !== toPort) {
      return { fromPort, toPort };
    }
  }

  // Pattern 2: "Port <from> is (already) in use, trying another one..." (Vite)
  const genericShift = clean.match(
    /\bport\s+(\d{2,5})\s+(?:is\s+)?(?:already\s+)?(?:in\s+use|busy|taken)\b.*(?:trying\s+another|another\s+one|different\s+port|next\s+available|available\s+port)/i
  );
  if (genericShift) {
    const fromPort = Number(genericShift[1]);
    if (isValid(fromPort)) {
      return { fromPort };
    }
  }

  return null;
}

export function extractConflictPortFromLine(line: string): number | null {
  const lower = line.toLowerCase();
  if (
    !lower.includes('eaddrinuse') &&
    !lower.includes('address already in use') &&
    !lower.includes('already in use')
  ) {
    return null;
  }
  const m = line.match(/(?::|port\s+)(\d{2,5})\b/i);
  if (!m) return null;
  const port = Number(m[1]);
  return port >= 80 && port <= 65535 ? port : null;
}

export async function killPortProcess(pid: number): Promise<void> {
  if (!Number.isInteger(pid) || pid <= 4 || pid === process.pid) {
    throw new Error(`Refusing to terminate protected PID ${pid}`);
  }

  if (process.platform === 'win32') {
    await new Promise<void>((resolve, reject) => {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, (err) => {
        // Exit code 128 means process already exited
        if (err && (err as NodeJS.ErrnoException & { code?: number }).code !== 128) {
          reject(new Error(`Failed to terminate PID ${pid}: ${err.message}`));
          return;
        }
        resolve();
      });
    });
    return;
  }

  try {
    process.kill(pid, 'SIGTERM');
  } catch (err) {
    throw new Error(
      `Failed to terminate PID ${pid}: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}
