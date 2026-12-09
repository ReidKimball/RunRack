import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IdePresetId, LauncherSettings, PortConflictPolicy } from '../../shared/types.js';

const VALID_IDE_PRESETS: ReadonlySet<IdePresetId> = new Set<IdePresetId>([
  'vscode',
  't3code',
  'antigravity',
  'antigravity-ide',
  'devin',
  'cursor',
  'windsurf',
  'kiro',
  'custom',
]);

const VALID_PORT_CONFLICT_POLICIES: ReadonlySet<PortConflictPolicy> = new Set<PortConflictPolicy>([
  'ask',
  'auto-stop',
  'allow-shift',
]);

function normalizeIdePreset(value: unknown): IdePresetId {
  return typeof value === 'string' && VALID_IDE_PRESETS.has(value as IdePresetId)
    ? (value as IdePresetId)
    : 'vscode';
}

export function normalizePortConflictPolicy(value: unknown): PortConflictPolicy {
  return typeof value === 'string' && VALID_PORT_CONFLICT_POLICIES.has(value as PortConflictPolicy)
    ? (value as PortConflictPolicy)
    : 'ask';
}

export function resolveDefaultRootFolder(): string {
  const home = os.homedir();
  const candidates =
    process.platform === 'win32'
      ? [path.join(home, 'Documents', 'Programming')]
      : [
          path.join(home, 'Documents', 'Programming'),
          path.join(home, 'Projects'),
          path.join(home, 'Developer'),
          path.join(home, 'Code'),
          path.join(home, 'Documents'),
        ];

  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return candidates[0];
}

export const DEFAULT_ROOT_FOLDER = resolveDefaultRootFolder();

export const DEFAULT_IGNORED_FOLDERS = [
  'runrack',
  'run-rack',
  'dev launcher',
  '_backups',
  '.venv',
  'node_modules',
  '.git',
  'Tests',
  'Bash Scripts',
  'PowerShell Scripts',
  'Linux Commands',
  'ffmpeg',
  'ffmpeg Scripts',
  'Premiere ExtendScripts',
  'ssh-remote configs',
  'shutter-encoder',
  'Docker',
  'chromadb',
  'YouTube',
  'Data Analysis',
  'Funding Research',
  'Fundamentals of Programming',
  'CS50 Harvard Intro to Programming with Python',
  'Udemy Complete 2024 Web Dev Bootcamp',
  'Udemy Node.js Backend Course',
  'JavaScript',
  'Python',
  'React',
  'nodejs',
  'LLMs',
  'MCP',
  'ngrok',
  'GitRepo',
];

export const DEFAULT_SETTINGS: LauncherSettings = {
  rootFolders: [DEFAULT_ROOT_FOLDER],
  ignoredFolders: DEFAULT_IGNORED_FOLDERS,
  port: 4111,
  idePreset: 'vscode',
  customIdeName: '',
  customIdeCommand: '',
  launchAtLogin: false,
  portConflictPolicy: 'ask',
};

export function getDefaultDataDir(baseDir = process.cwd()): string {
  const preferred = path.resolve(baseDir, '.runrack-data');
  if (fs.existsSync(preferred)) {
    return preferred;
  }
  const legacy = path.resolve(baseDir, '.dev-launcher-data');
  if (fs.existsSync(legacy)) {
    return legacy;
  }
  return preferred;
}

/**
 * Copies config.json and overrides.json from a legacy packaged appData folder
 * (e.g. %APPDATA%/Dev Launcher) into the new RunRack userData folder on first run.
 */
export function migrateLegacyDataFiles(legacyDir: string, targetDir: string): void {
  const files = ['config.json', 'overrides.json'];
  try {
    const hasAnyLegacy = files.some((file) => fs.existsSync(path.join(legacyDir, file)));
    if (!hasAnyLegacy) return;
    fs.mkdirSync(targetDir, { recursive: true });
    for (const file of files) {
      const src = path.join(legacyDir, file);
      const dest = path.join(targetDir, file);
      if (fs.existsSync(src) && !fs.existsSync(dest)) {
        fs.copyFileSync(src, dest);
      }
    }
  } catch {
    // Never block startup on optional legacy data migration
  }
}

export function loadSettings(dataDir = getDefaultDataDir()): LauncherSettings {
  const configPath = path.join(dataDir, 'config.json');
  try {
    if (fs.existsSync(configPath)) {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as Partial<LauncherSettings>;
      return {
        rootFolders:
          Array.isArray(raw.rootFolders) && raw.rootFolders.length > 0
            ? raw.rootFolders.map((f) => path.normalize(String(f).trim())).filter(Boolean)
            : [...DEFAULT_SETTINGS.rootFolders],
        ignoredFolders: Array.isArray(raw.ignoredFolders)
          ? raw.ignoredFolders.map((f) => String(f).trim()).filter(Boolean)
          : [...DEFAULT_SETTINGS.ignoredFolders],
        port: typeof raw.port === 'number' && raw.port > 0 ? raw.port : DEFAULT_SETTINGS.port,
        idePreset: normalizeIdePreset(raw.idePreset),
        customIdeName: typeof raw.customIdeName === 'string' ? raw.customIdeName.trim() : '',
        customIdeCommand:
          typeof raw.customIdeCommand === 'string' ? raw.customIdeCommand.trim() : '',
        launchAtLogin: Boolean(raw.launchAtLogin),
        portConflictPolicy: normalizePortConflictPolicy(raw.portConflictPolicy),
      };
    }
  } catch {
    // Fall back to defaults on corrupted config
  }
  return {
    rootFolders: [...DEFAULT_SETTINGS.rootFolders],
    ignoredFolders: [...DEFAULT_SETTINGS.ignoredFolders],
    port: DEFAULT_SETTINGS.port,
    idePreset: DEFAULT_SETTINGS.idePreset,
    customIdeName: DEFAULT_SETTINGS.customIdeName,
    customIdeCommand: DEFAULT_SETTINGS.customIdeCommand,
    launchAtLogin: DEFAULT_SETTINGS.launchAtLogin,
    portConflictPolicy: DEFAULT_SETTINGS.portConflictPolicy,
  };
}

export function saveSettings(
  settings: LauncherSettings,
  dataDir = getDefaultDataDir()
): LauncherSettings {
  fs.mkdirSync(dataDir, { recursive: true });
  const normalized: LauncherSettings = {
    rootFolders: Array.from(
      new Set(settings.rootFolders.map((f) => path.normalize(f.trim())).filter(Boolean))
    ),
    ignoredFolders: Array.from(
      new Set(settings.ignoredFolders.map((f) => f.trim()).filter(Boolean))
    ),
    port: settings.port > 0 ? settings.port : DEFAULT_SETTINGS.port,
    idePreset: normalizeIdePreset(settings.idePreset),
    customIdeName: (settings.customIdeName ?? '').trim(),
    customIdeCommand: (settings.customIdeCommand ?? '').trim(),
    launchAtLogin: Boolean(settings.launchAtLogin),
    portConflictPolicy: normalizePortConflictPolicy(settings.portConflictPolicy),
  };
  const configPath = path.join(dataDir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify(normalized, null, 2), 'utf-8');
  return normalized;
}

export function toDisplayPath(absPath: string): string {
  const normalized = path.normalize(absPath);
  const home = path.normalize(os.homedir());
  const docs = path.join(home, 'Documents');

  if (normalized.toLowerCase().startsWith(docs.toLowerCase() + path.sep)) {
    const rel = normalized.slice(docs.length + 1).replace(/\\/g, '/');
    return `~/${rel}`;
  }
  if (normalized.toLowerCase().startsWith(home.toLowerCase() + path.sep)) {
    const rel = normalized.slice(home.length + 1).replace(/\\/g, '/');
    return `~/${rel}`;
  }
  return normalized.replace(/\\/g, '/');
}
