import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DiagnosticsReport, RuntimeMode, SnapshotPayload } from '../../shared/types.js';
import { getDefaultDataDir } from './config.js';

const DEFAULT_MAX_LOG_BYTES = 1_048_576; // 1 MB

const ENV_ASSIGNMENT_REGEX =
  /\b([A-Za-z_][A-Za-z0-9_]*(?:(?<!mon|don|tur|hot|joc|hoc)KEY|TOKEN|SECRET|PASSWORD|PASSWD|AUTH(?!OR)|CREDENTIAL|CREDENTIALS|DSN|WEBHOOK)[A-Za-z0-9_]*|(?:DATABASE|REDIS|MONGO(?:DB)?|POSTGRES(?:QL)?|MYSQL|AMQP|SUPABASE)_U(?:RL|RI))\s*=\s*(?!\[REDACTED\])(?:"[^"]*"|'[^']*'|[^\s,;)"']+)/gi;

const URL_CREDENTIALS_REGEX =
  /\b([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)(?!\[REDACTED\]@)([^\s/:@"']*:[^\s/@"']+)@/g;

const AUTH_SCHEME_REGEX =
  /\b(Bearer|Basic)\s+(?!\[REDACTED\])(?!(?:token|auth|authentication|credentials?|scheme|header)\b)([^\s"',;)\]}]+)/gi;

const STANDALONE_TOKEN_REGEXES: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{16,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{16,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{12,}\b/g,
  /\blin_api_[A-Za-z0-9]{16,}\b/g,
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scrubHomePaths(input: string, explicitHomeDir?: string): string {
  let result = input;
  const rawHome = (explicitHomeDir ?? os.homedir()).trim();
  const cleanHome = rawHome.replace(/[\\/]+$/, '');

  if (cleanHome && cleanHome !== '/' && !/^[A-Za-z]:$/.test(cleanHome)) {
    if (/^[A-Za-z]:/.test(cleanHome)) {
      const parts = cleanHome.split(/[\\/]+/).filter(Boolean);
      if (parts.length >= 2) {
        const pattern = new RegExp(
          `(?<![A-Za-z0-9])${parts.map(escapeRegExp).join('(?:\\\\\\\\|\\\\|\\/)')}(?=$|[\\\\/\\s"'\`,:;<>()\\[\\]{}])`,
          'gi'
        );
        result = result.replace(pattern, '~');
      }
    } else if (cleanHome.startsWith('/')) {
      const parts = cleanHome.split(/\/+/).filter(Boolean);
      if (parts.length >= 1) {
        const pattern = new RegExp(
          `(?<!https?:\\/)(?<![A-Za-z0-9._-])\\/${parts.map(escapeRegExp).join('\\/+')}(?=$|[\\\\/\\s"'\`,:;<>()\\[\\]{}])`,
          'g'
        );
        result = result.replace(pattern, '~');
      }
    } else {
      const forward = escapeRegExp(cleanHome.replace(/\\/g, '/'));
      const backward = escapeRegExp(cleanHome.replace(/\//g, '\\'));
      const pattern = new RegExp(
        `(?:${forward}|${backward})(?=$|[\\\\/\\s"'\`,:;<>()\\[\\]{}])`,
        'g'
      );
      result = result.replace(pattern, '~');
    }
  }

  // Generic OS user home paths across Windows, macOS, and Linux
  result = result.replace(
    /(?<![A-Za-z0-9])[A-Za-z]:(?:\\\\|\\|\/)Users(?:\\\\|\\|\/)[^\\/\s"'`,:;<>()[\]{}]+/gi,
    '~'
  );
  result = result.replace(
    /(?<!https?:\/)(?<![A-Za-z0-9._-])\/Users\/[^/\s"'`,:;<>()[\]{}]+/g,
    '~'
  );
  result = result.replace(
    /(?<!https?:\/)(?<![A-Za-z0-9._-])\/home\/[^/\s"'`,:;<>()[\]{}]+/g,
    '~'
  );

  return result;
}

export function scrubSensitiveText(input: string, options?: { homeDir?: string }): string {
  if (!input) return '';

  let result = scrubHomePaths(input, options?.homeDir);

  result = result.replace(ENV_ASSIGNMENT_REGEX, '$1=[REDACTED]');
  result = result.replace(URL_CREDENTIALS_REGEX, '$1[REDACTED]@');
  result = result.replace(AUTH_SCHEME_REGEX, (_match, scheme: string) => {
    const normalizedScheme = `${scheme[0].toUpperCase()}${scheme.slice(1).toLowerCase()}`;
    return `${normalizedScheme} [REDACTED]`;
  });

  for (const tokenRegex of STANDALONE_TOKEN_REGEXES) {
    result = result.replace(tokenRegex, '[REDACTED]');
  }

  return result;
}

export interface AppLoggerOptions {
  dataDir?: string;
  maxBytes?: number;
  homeDir?: string;
}

export class AppLogger {
  private readonly dataDir: string;
  private readonly maxBytes: number;
  private readonly homeDir?: string;
  private readonly logFilePath: string;
  private readonly backupLogFilePath: string;

  constructor(options?: AppLoggerOptions) {
    this.dataDir = options?.dataDir ?? getDefaultDataDir();
    this.maxBytes =
      typeof options?.maxBytes === 'number' && options.maxBytes > 0
        ? options.maxBytes
        : DEFAULT_MAX_LOG_BYTES;
    this.homeDir = options?.homeDir;
    this.logFilePath = path.join(this.dataDir, 'app.log');
    this.backupLogFilePath = path.join(this.dataDir, 'app.log.1');
  }

  public getLogFilePath(): string {
    return this.logFilePath;
  }

  public info(scope: string, message: string): void {
    this.write('INFO', scope, message);
  }

  public warn(scope: string, message: string): void {
    this.write('WARN', scope, message);
  }

  public error(scope: string, message: string, err?: unknown): void {
    let combined = message;
    if (err !== undefined && err !== null) {
      const detail = err instanceof Error ? err.message : String(err);
      if (detail && !combined.includes(detail)) {
        combined = combined ? `${combined}: ${detail}` : detail;
      }
    }
    this.write('ERROR', scope, combined);
  }

  public readRecentLines(limit = 30): string[] {
    if (limit <= 0) return [];
    const currentLines = this.readFileLines(this.logFilePath);
    if (currentLines.length >= limit) {
      return currentLines.slice(-limit);
    }
    const needed = limit - currentLines.length;
    const backupLines = this.readFileLines(this.backupLogFilePath);
    return [...backupLines.slice(-needed), ...currentLines];
  }

  private readFileLines(filePath: string): string[] {
    try {
      if (!fs.existsSync(filePath)) return [];
      const raw = fs.readFileSync(filePath, 'utf-8');
      return raw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => scrubSensitiveText(line, { homeDir: this.homeDir }));
    } catch {
      return [];
    }
  }

  private write(level: 'INFO' | 'WARN' | 'ERROR', scope: string, rawMessage: string): void {
    try {
      const cleanScope = scrubSensitiveText(scope.trim() || 'app', { homeDir: this.homeDir })
        .split(/\r?\n/)
        .map((part) => part.trim())
        .filter(Boolean)
        .join(' ');
      const singleLine = rawMessage
        .split(/\r?\n/)
        .map((part) => part.trim())
        .filter(Boolean)
        .join(' | ');
      const scrubbed = scrubSensitiveText(singleLine, { homeDir: this.homeDir });
      const line = `[${new Date().toISOString()}] [${level}] [${cleanScope}] ${scrubbed}\n`;
      const lineBytes = Buffer.byteLength(line, 'utf-8');

      fs.mkdirSync(this.dataDir, { recursive: true });

      if (fs.existsSync(this.logFilePath)) {
        const stat = fs.statSync(this.logFilePath);
        if (stat.size > 0 && stat.size + lineBytes > this.maxBytes) {
          fs.rmSync(this.backupLogFilePath, { force: true });
          fs.renameSync(this.logFilePath, this.backupLogFilePath);
        }
      }

      fs.appendFileSync(this.logFilePath, line, 'utf-8');
    } catch {
      // Never allow local diagnostic logging failures to crash the application
    }
  }
}

export function readAppVersion(): string {
  const moduleDir = (() => {
    try {
      return path.dirname(fileURLToPath(import.meta.url));
    } catch {
      return '';
    }
  })();

  const candidates = [
    ...(moduleDir
      ? [
          path.resolve(moduleDir, '..', '..', 'package.json'),
          path.resolve(moduleDir, '..', '..', '..', 'package.json'),
          path.resolve(moduleDir, '..', '..', '..', '..', 'package.json'),
        ]
      : []),
    path.resolve(process.cwd(), 'package.json'),
  ];

  let fallbackVersion: string | null = null;
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf-8')) as {
        name?: unknown;
        version?: unknown;
      };
      if (typeof parsed.version === 'string' && parsed.version.trim()) {
        if (parsed.name === 'runrack' || parsed.name === 'dev-launcher') {
          return parsed.version.trim();
        }
        fallbackVersion ??= parsed.version.trim();
      }
    } catch {
      // Ignore unreadable candidate package.json
    }
  }

  return fallbackVersion ?? '2.0.0';
}

export interface BuildDiagnosticsReportOptions {
  snapshot: SnapshotPayload;
  dataDir: string;
  runtimeMode: RuntimeMode;
  logger: AppLogger;
  platform?: string;
  arch?: string;
  osRelease?: string;
  nodeVersion?: string;
  homeDir?: string;
  appVersion?: string;
}

export function buildDiagnosticsReport(
  options: BuildDiagnosticsReportOptions
): DiagnosticsReport {
  const { snapshot, runtimeMode, logger, homeDir } = options;
  const detectedIdes = snapshot.availableIdes
    .filter((ide) => ide.installed && ide.id !== 'custom')
    .map((ide) => ide.label);

  return {
    appVersion: options.appVersion ?? readAppVersion(),
    platform: options.platform ?? process.platform,
    arch: options.arch ?? process.arch,
    osRelease: scrubSensitiveText(options.osRelease ?? os.release(), { homeDir }),
    nodeVersion: options.nodeVersion ?? process.version,
    runtimeMode,
    idePreset: snapshot.settings.idePreset,
    detectedIdes,
    rootFolderCount: snapshot.settings.rootFolders.length,
    projectCount: snapshot.projects.length,
    runningProjectCount: snapshot.totalRunningProjects,
    runningServiceCount: snapshot.totalRunningServices,
    logFilePath: scrubSensitiveText(logger.getLogFilePath(), { homeDir }),
    recentErrors: logger
      .readRecentLines(25)
      .map((line) => scrubSensitiveText(line, { homeDir })),
    generatedAt: new Date().toISOString(),
  };
}

export function formatDiagnosticsMarkdown(report: DiagnosticsReport): string {
  const detectedIdesText =
    report.detectedIdes.length > 0 ? report.detectedIdes.join(', ') : 'None detected';
  const recentLogText =
    report.recentErrors.length > 0
      ? report.recentErrors.join('\n')
      : 'No recent internal log entries recorded.';

  return [
    '### Environment',
    `- **App Version:** ${report.appVersion}`,
    `- **OS:** ${report.platform} (${report.arch}) — ${report.osRelease}`,
    `- **Runtime:** ${report.runtimeMode} (Node ${report.nodeVersion})`,
    `- **IDE Preset:** ${report.idePreset}`,
    `- **Detected IDEs:** ${detectedIdesText}`,
    `- **Workspace Summary:** ${report.rootFolderCount} root folder(s), ${report.projectCount} discovered project(s), ${report.runningProjectCount} running project(s) (${report.runningServiceCount} active service(s))`,
    `- **Log Path:** \`${report.logFilePath}\``,
    `- **Generated At:** ${report.generatedAt}`,
    '',
    '### Recent Internal Log (app.log)',
    '```text',
    recentLogText,
    '```',
  ].join('\n');
}
