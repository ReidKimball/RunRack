import fs from 'node:fs';
import path from 'node:path';
import type { ExpectedPortSource, ServiceDefinition } from '../../shared/types.js';
import { getDefaultDataDir } from './config.js';

export type LearnedPortsMap = Record<string, number>;

export function makeLearnedPortKey(projectPath: string, serviceId: string): string {
  return `${path.normalize(projectPath).toLowerCase()}::${serviceId.toLowerCase()}`;
}

export function loadLearnedPorts(dataDir = getDefaultDataDir()): LearnedPortsMap {
  const filePath = path.join(dataDir, 'learned-ports.json');
  try {
    if (!fs.existsSync(filePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: LearnedPortsMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isInteger(v) && v >= 80 && v <= 65535) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveLearnedPort(
  projectPath: string,
  serviceId: string,
  port: number,
  dataDir = getDefaultDataDir()
): LearnedPortsMap {
  const map = loadLearnedPorts(dataDir);
  if (!Number.isInteger(port) || port < 80 || port > 65535) {
    return map;
  }
  const key = makeLearnedPortKey(projectPath, serviceId);
  if (map[key] === port) {
    return map;
  }
  map[key] = port;
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'learned-ports.json'), JSON.stringify(map, null, 2), 'utf-8');
  } catch {
    // Non-fatal: keep running even if persistence fails
  }
  return map;
}

/**
 * Resolves a service's effective target port using precedence:
 * 1. Explicit expectedPort (override / manifest / CLI --port)
 * 2. Learned clean port (observed from a non-drifted run)
 * 3. Inferred framework default (e.g. Vite 5173, Next 3000)
 */
export function resolveTargetPort(
  service: Pick<ServiceDefinition, 'id' | 'expectedPort' | 'expectedPortSource'>,
  projectPath: string,
  learnedPorts: LearnedPortsMap
): { port?: number; source?: ExpectedPortSource } {
  if (service.expectedPortSource === 'explicit' && typeof service.expectedPort === 'number') {
    return { port: service.expectedPort, source: 'explicit' };
  }
  const learned = learnedPorts[makeLearnedPortKey(projectPath, service.id)];
  if (typeof learned === 'number' && Number.isInteger(learned) && learned >= 80 && learned <= 65535) {
    return { port: learned, source: 'learned' };
  }
  if (typeof service.expectedPort === 'number') {
    return { port: service.expectedPort, source: service.expectedPortSource ?? 'inferred' };
  }
  return {};
}
