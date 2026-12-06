import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LauncherSettings } from '../../shared/types.js';

export const DEFAULT_ROOT_FOLDER = path.join(os.homedir(), 'Documents', 'Programming');

export const DEFAULT_IGNORED_FOLDERS = [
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
};

export function getDefaultDataDir(): string {
  return path.resolve(process.cwd(), '.dev-launcher-data');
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
      };
    }
  } catch {
    // Fall back to defaults on corrupted config
  }
  return {
    rootFolders: [...DEFAULT_SETTINGS.rootFolders],
    ignoredFolders: [...DEFAULT_SETTINGS.ignoredFolders],
    port: DEFAULT_SETTINGS.port,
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
