import fs from 'node:fs';
import path from 'node:path';
import type { ServiceDefinition } from '../../shared/types.js';
import { getDefaultDataDir } from './config.js';

export interface ProjectOverride {
  services: ServiceDefinition[];
}

export type OverridesMap = Record<string, ProjectOverride>;

function normalizeKey(projectPath: string): string {
  return path.normalize(projectPath).toLowerCase();
}

function slugifyId(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'service'
  );
}

export function loadOverrides(dataDir = getDefaultDataDir()): OverridesMap {
  const filePath = path.join(dataDir, 'overrides.json');
  try {
    if (!fs.existsSync(filePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as OverridesMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getProjectOverride(
  projectPath: string,
  overrides: OverridesMap
): ProjectOverride | undefined {
  return overrides[normalizeKey(projectPath)];
}

export function saveProjectOverride(
  projectPath: string,
  services: Array<Partial<ServiceDefinition>>,
  dataDir = getDefaultDataDir()
): ServiceDefinition[] {
  const cleaned: ServiceDefinition[] = [];
  const usedIds = new Set<string>();

  for (const raw of services) {
    const name = String(raw.name ?? '').trim();
    const command = String(raw.command ?? '').trim();
    if (!name || !command) continue;

    const baseId = slugifyId(String(raw.id ?? name));
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${baseId}-${suffix++}`;
    }
    usedIds.add(id);

    const cwdRaw = String(raw.cwd ?? '').trim();
    const cwd = cwdRaw
      ? path.isAbsolute(cwdRaw)
        ? path.normalize(cwdRaw)
        : path.resolve(projectPath, cwdRaw)
      : path.normalize(projectPath);

    const expectedPort =
      typeof raw.expectedPort === 'number' && raw.expectedPort >= 80 && raw.expectedPort <= 65535
        ? Math.floor(raw.expectedPort)
        : undefined;

    cleaned.push({
      id,
      name,
      framework: raw.framework ? String(raw.framework).trim() || undefined : undefined,
      command,
      cwd,
      expectedPort,
      expectedPortSource: expectedPort ? 'explicit' : undefined,
    });
  }

  if (cleaned.length === 0) {
    throw new Error('At least one valid service with a name and command is required.');
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const overrides = loadOverrides(dataDir);
  overrides[normalizeKey(projectPath)] = { services: cleaned };
  fs.writeFileSync(path.join(dataDir, 'overrides.json'), JSON.stringify(overrides, null, 2), 'utf-8');
  return cleaned;
}

export function deleteProjectOverride(
  projectPath: string,
  dataDir = getDefaultDataDir()
): void {
  const filePath = path.join(dataDir, 'overrides.json');
  if (!fs.existsSync(filePath)) return;
  const overrides = loadOverrides(dataDir);
  const key = normalizeKey(projectPath);
  if (!(key in overrides)) return;
  delete overrides[key];
  fs.writeFileSync(filePath, JSON.stringify(overrides, null, 2), 'utf-8');
}
