import { FolderOpen, Pencil, Play, RotateCw, Square, Terminal } from 'lucide-react';
import type { LogEntry, ProjectState, ServiceState } from '../../../shared/types';
import { IdeIcon } from './IdeIcon';
import { LogConsole } from './LogConsole';
import { ServerCard } from './ServerCard';

interface ProjectStageProps {
  project: ProjectState | null;
  ideLabel: string;
  ideIconUrl?: string;
  logs: LogEntry[];
  activeLogTab: string;
  busyKeys: Set<string>;
  onSelectLogTab: (tab: string) => void;
  onClearLogs: () => void;
  onStartProject: (id: string) => void;
  onStopProject: (id: string) => void;
  onRestartProject: (id: string) => void;
  onToggleService: (projectId: string, service: ServiceState) => void;
  onRestartService: (projectId: string, service: ServiceState) => void;
  onKillConflictAndRetry: (projectId: string, service: ServiceState) => void;
  onReclaimPort: (projectId: string, service: ServiceState) => void;
  onInstallAndRetry: (projectId: string, service: ServiceState) => void;
  onOpenFolder: (id: string) => void;
  onOpenTerminal: (id: string) => void;
  onOpenIde: (id: string) => void;
  onEditServices: (project: ProjectState) => void;
}

export function ProjectStage({
  project,
  ideLabel,
  ideIconUrl,
  logs,
  activeLogTab,
  busyKeys,
  onSelectLogTab,
  onClearLogs,
  onStartProject,
  onStopProject,
  onRestartProject,
  onToggleService,
  onRestartService,
  onKillConflictAndRetry,
  onReclaimPort,
  onInstallAndRetry,
  onOpenFolder,
  onOpenTerminal,
  onOpenIde,
  onEditServices,
}: ProjectStageProps) {
  const isMac =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);

  if (!project) {
    return (
      <main className="flex-1 flex items-center justify-center p-8">
        <div className="text-center max-w-sm space-y-2">
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            Select a project
          </h2>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Choose a project from the sidebar or press{' '}
            <span className="font-mono">{isMac ? '⌘K' : 'Ctrl+K'}</span> to jump and launch its dev
            servers.
          </p>
        </div>
      </main>
    );
  }

  const anyRunning = project.runningCount > 0;
  const projectBusy = busyKeys.has(`project:${project.id}`);

  return (
    <main className="flex-1 flex flex-col overflow-y-auto p-6 sm:p-7 gap-5 min-w-0">
      {/* Project Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1
              className="text-2xl font-bold tracking-tight truncate"
              style={{ color: 'var(--text-primary)' }}
            >
              {project.name}
            </h1>
            {project.stackBadges.length > 0 && (
              <span
                className="px-2.5 py-0.5 rounded-md text-xs font-medium border"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                {project.stackBadges.join(' · ')}
              </span>
            )}
          </div>
          <p
            className="text-xs font-mono mt-1 truncate"
            style={{ color: 'var(--text-muted)' }}
            title={project.path}
          >
            {project.displayPath}
          </p>
        </div>

        {/* Project Controls: Separated Restart & Stop (or Start) + Open Folder + VS Code */}
        <div className="flex items-center gap-3 flex-wrap">
          {anyRunning ? (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={projectBusy}
                onClick={() => onRestartProject(project.id)}
                className="h-9 px-3.5 rounded-lg text-sm font-medium border inline-flex items-center gap-1.5 transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--accent-cyan-soft)',
                  borderColor: 'var(--accent-cyan-border)',
                  color: 'var(--accent-cyan)',
                }}
              >
                <RotateCw className={`w-3.5 h-3.5 ${projectBusy ? 'animate-spin' : ''}`} />
                <span>Restart</span>
              </button>

              <button
                type="button"
                disabled={projectBusy}
                onClick={() => onStopProject(project.id)}
                className="h-9 px-3.5 rounded-lg text-sm font-medium border inline-flex items-center gap-1.5 transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--accent-red-soft)',
                  borderColor: 'var(--accent-red-border)',
                  color: 'var(--accent-red)',
                }}
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={projectBusy}
              onClick={() => onStartProject(project.id)}
              className="h-9 px-4 rounded-lg text-sm font-medium border inline-flex items-center gap-1.5 transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--accent-emerald-soft)',
                borderColor: 'var(--accent-emerald-border)',
                color: 'var(--accent-emerald)',
              }}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{projectBusy ? 'Starting…' : 'Start'}</span>
            </button>
          )}

          <div
            className="h-6 w-px hidden sm:block"
            style={{ backgroundColor: 'var(--border-subtle)' }}
          />

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenFolder(project.id)}
              title={`Open ${project.path} in ${isMac ? 'Finder' : 'Explorer'}`}
              className="h-9 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer hover:bg-[var(--bg-surface-hover)]"
              style={{
                color: 'var(--text-secondary)',
              }}
            >
              <FolderOpen className="w-4 h-4" />
              <span>Open Folder</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenTerminal(project.id)}
              title={`Open terminal in ${project.path}`}
              className="h-9 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer hover:bg-[var(--bg-surface-hover)]"
              style={{
                color: 'var(--text-secondary)',
              }}
            >
              <Terminal className="w-4 h-4" />
              <span>Terminal</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenIde(project.id)}
              title={`Open ${project.name} in ${ideLabel}`}
              className="h-9 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer hover:bg-[var(--bg-surface-hover)]"
              style={{
                color: 'var(--text-secondary)',
              }}
            >
              <IdeIcon iconUrl={ideIconUrl} size={16} />
              <span>{ideLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => onEditServices(project)}
              title="Edit services"
              aria-label="Edit services"
              className="h-9 w-9 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-surface-hover)]"
              style={{
                color: project.hasCustomOverrides ? 'var(--accent-cyan)' : 'var(--text-muted)',
              }}
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Multi-Server Cards Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {project.services.map((service) => (
          <ServerCard
            key={service.id}
            service={service}
            busy={busyKeys.has(`service:${project.id}:${service.id}`)}
            onToggle={(svc) => onToggleService(project.id, svc)}
            onRestart={(svc) => onRestartService(project.id, svc)}
            onKillConflictAndRetry={(svc) => onKillConflictAndRetry(project.id, svc)}
            onReclaimPort={(svc) => onReclaimPort(project.id, svc)}
            onInstallAndRetry={(svc) => onInstallAndRetry(project.id, svc)}
          />
        ))}
      </div>

      {/* Collapsible Tabbed Live Console */}
      <LogConsole
        services={project.services}
        activeTab={activeLogTab}
        logs={logs}
        onSelectTab={onSelectLogTab}
        onClear={onClearLogs}
      />
    </main>
  );
}
