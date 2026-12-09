export type ServiceStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'error';

export type LogLevel = 'info' | 'success' | 'warn' | 'error' | 'plain';

export interface LogEntry {
  id: string;
  projectId: string;
  serviceId: string;
  serviceName: string;
  timestamp: string; // HH:MM:SS
  stream: 'stdout' | 'stderr' | 'system';
  level: LogLevel;
  message: string;
}

export interface PortConflict {
  port: number;
  pid?: number;
  processName?: string;
  projectId?: string;
  projectName?: string;
  serviceId?: string;
  serviceName?: string;
}

export interface PortDrift {
  expectedPort: number;
  actualPort: number;
  holderProjectId?: string;
  holderProjectName?: string;
  holderServiceId?: string;
  holderServiceName?: string;
  holderPid?: number;
  holderProcessName?: string;
}

export type ExpectedPortSource = 'explicit' | 'learned' | 'inferred';

export type PortConflictPolicy = 'ask' | 'auto-stop' | 'allow-shift';

export type StartConflictAction = 'stop-conflicting' | 'allow-shift';

export interface PreflightPortConflict {
  port: number;
  targetServiceId: string;
  targetServiceName: string;
  holder:
    | {
        kind: 'managed';
        projectId: string;
        projectName: string;
        serviceId: string;
        serviceName: string;
      }
    | {
        kind: 'external';
        pid: number;
        processName: string;
      };
}

export interface PreflightCheckResult {
  projectId: string;
  projectName: string;
  serviceId?: string;
  serviceName?: string;
  conflicts: PreflightPortConflict[];
}

export interface MissingDependencyInfo {
  ecosystem: 'node' | 'python' | 'ruby' | 'php' | 'go' | 'rust' | 'unknown';
  missingItem: string;
  reason: string;
  installCommand?: string;
  installCwd: string;
  packageManagerLabel?: string;
}

export interface ListeningPort {
  port: number;
  pid: number;
  processName: string;
  commandLine?: string;
  managedByLauncher: boolean;
  projectId?: string;
  projectName?: string;
  serviceId?: string;
  serviceName?: string;
}

export interface ServiceDefinition {
  id: string;
  name: string; // e.g., "web", "api", "client", "server", "vite"
  framework?: string; // e.g., "Next.js", "Vite", "Express", "FastAPI"
  command: string; // e.g., "npm run dev:client"
  cwd: string; // absolute working directory for this service
  expectedPort?: number;
  expectedPortSource?: ExpectedPortSource;
}

export interface ServiceState extends ServiceDefinition {
  status: ServiceStatus;
  pid?: number;
  startedAt?: number; // epoch ms
  uptimeSeconds?: number;
  memoryMb?: number;
  detectedPort?: number;
  detectedUrl?: string;
  lastExitCode?: number | null;
  lastError?: string;
  portConflict?: PortConflict;
  portDrift?: PortDrift;
  missingDependency?: MissingDependencyInfo;
  installingDependencies?: boolean;
}

export interface ProjectState {
  id: string; // stable slug from folder path
  name: string; // folder name e.g. "financial-copilot"
  path: string; // absolute folder path
  displayPath: string; // e.g. "~/Programming/financial-copilot"
  stackBadges: string[]; // e.g. ["Next", "FastAPI"] or ["Vite", "Express"]
  services: ServiceState[];
  runningCount: number;
  totalCount: number;
  source: 'auto' | 'mprocs' | 'manifest' | 'override';
  hasCustomOverrides?: boolean;
}

export type IdePresetId =
  | 'vscode'
  | 't3code'
  | 'antigravity'
  | 'antigravity-ide'
  | 'devin'
  | 'cursor'
  | 'windsurf'
  | 'kiro'
  | 'custom';

export interface IdeOption {
  id: IdePresetId;
  label: string;
  installed: boolean;
  resolvedPath?: string;
  iconUrl?: string;
}

export interface LauncherSettings {
  rootFolders: string[];
  ignoredFolders: string[];
  port: number;
  idePreset: IdePresetId;
  customIdeName?: string;
  customIdeCommand?: string;
  launchAtLogin?: boolean;
  portConflictPolicy?: PortConflictPolicy;
}

export interface SnapshotPayload {
  projects: ProjectState[];
  settings: LauncherSettings;
  availableIdes: IdeOption[];
  totalRunningProjects: number;
  totalRunningServices: number;
  totalMemoryMb: number;
}

export type ServerEvent =
  | { type: 'snapshot'; data: SnapshotPayload }
  | { type: 'project-update'; data: ProjectState }
  | { type: 'log'; data: LogEntry }
  | { type: 'logs-cleared'; data: { projectId: string; serviceId?: string } };

export type RuntimeMode = 'electron-packaged' | 'electron-dev' | 'node-server';

export type FeedbackCategory = 'feature-idea' | 'workflow-friction' | 'general';

export interface DiagnosticsReport {
  appVersion: string;
  platform: string;
  arch: string;
  osRelease: string;
  nodeVersion: string;
  runtimeMode: RuntimeMode;
  idePreset: IdePresetId;
  detectedIdes: string[];
  rootFolderCount: number;
  projectCount: number;
  runningProjectCount: number;
  runningServiceCount: number;
  logFilePath: string;
  recentErrors: string[];
  generatedAt: string;
}

export interface DiagnosticsResponse {
  report: DiagnosticsReport;
  markdown: string;
}
