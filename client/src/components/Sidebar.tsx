import { Play } from 'lucide-react';
import type { ProjectState } from '../../../shared/types';

interface SidebarProps {
  projects: ProjectState[];
  selectedProjectId: string | null;
  busyKeys: Set<string>;
  onSelectProject: (id: string) => void;
  onStartProject: (id: string) => void;
  onStopAll: () => void;
}

export function Sidebar({
  projects,
  selectedProjectId,
  busyKeys,
  onSelectProject,
  onStartProject,
  onStopAll,
}: SidebarProps) {
  const runningProjects = projects.filter((p) => p.runningCount > 0);
  const stoppedProjects = projects.filter((p) => p.runningCount === 0);
  const stoppingAll = busyKeys.has('__stop_all__');

  return (
    <aside
      className="w-[272px] shrink-0 border-r flex flex-col overflow-y-auto select-none"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Running Section — Single source of truth for running count + global Stop All */}
      <div className="px-3 pt-4 pb-3">
        <div className="flex items-center justify-between px-1.5 mb-2.5">
          <div className="flex items-center gap-2">
            <span
              className="text-[11px] font-semibold tracking-wider uppercase"
              style={{ color: 'var(--text-muted)' }}
            >
              RUNNING · {runningProjects.length}
            </span>
            {runningProjects.length > 0 && (
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: 'var(--accent-emerald)' }}
              />
            )}
          </div>

          {runningProjects.length > 0 && (
            <button
              type="button"
              disabled={stoppingAll}
              onClick={onStopAll}
              title="Stop all running dev servers across all projects"
              className="px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--accent-red-soft)',
                borderColor: 'var(--accent-red-border)',
                color: 'var(--accent-red)',
              }}
            >
              {stoppingAll ? 'Stopping…' : 'Stop All'}
            </button>
          )}
        </div>

        {runningProjects.length === 0 ? (
          <div
            className="px-2.5 py-3 rounded-lg text-xs border border-dashed"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            No active servers
          </div>
        ) : (
          <div className="space-y-1">
            {runningProjects.map((project) => {
              const isSelected = project.id === selectedProjectId;
              const isMulti = project.totalCount > 1;
              const hasDrift = project.services.some(
                (s) => (s.status === 'running' || s.status === 'starting') && Boolean(s.portDrift)
              );
              return (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => onSelectProject(project.id)}
                  title={hasDrift ? `${project.name} — running on a shifted port` : undefined}
                  className="relative w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer"
                  style={{
                    backgroundColor: isSelected ? 'var(--bg-selected)' : 'transparent',
                    color: 'var(--text-primary)',
                    boxShadow: isSelected ? 'var(--shadow-card)' : undefined,
                  }}
                >
                  {isSelected && (
                    <span
                      className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full"
                      style={{ backgroundColor: 'var(--accent-cyan)' }}
                    />
                  )}
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: hasDrift
                          ? 'var(--accent-amber)'
                          : 'var(--accent-emerald)',
                      }}
                    />
                    <span className="text-[13.5px] font-medium truncate">{project.name}</span>
                  </span>
                  <span
                    className="px-1.5 py-0.5 rounded text-[11px] font-mono font-medium border shrink-0"
                    style={
                      isMulti
                        ? {
                            backgroundColor: 'var(--accent-cyan-soft)',
                            borderColor: 'var(--accent-cyan-border)',
                            color: 'var(--accent-cyan)',
                          }
                        : {
                            backgroundColor: 'var(--accent-emerald-soft)',
                            borderColor: 'var(--accent-emerald-border)',
                            color: 'var(--accent-emerald)',
                          }
                    }
                  >
                    {project.runningCount}/{project.totalCount}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div
        className="mx-3 border-t"
        style={{ borderColor: 'var(--border-subtle)' }}
      />

      {/* Stopped Projects Section — Clean, zero port clutter */}
      <div className="px-3 pt-3.5 pb-4 flex-1">
        <div className="px-1.5 mb-2">
          <span
            className="text-[11px] font-semibold tracking-wider uppercase"
            style={{ color: 'var(--text-muted)' }}
          >
            PROJECTS
          </span>
        </div>

        {stoppedProjects.length === 0 ? (
          <div className="px-2 py-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            {projects.length === 0 ? 'No projects found' : 'All projects running'}
          </div>
        ) : (
          <div className="space-y-0.5">
            {stoppedProjects.map((project) => {
              const isSelected = project.id === selectedProjectId;
              const isBusy = busyKeys.has(`project:${project.id}`);
              return (
                <div
                  key={project.id}
                  onClick={() => onSelectProject(project.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectProject(project.id);
                    }
                  }}
                  className="relative group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg transition-colors cursor-pointer"
                  style={{
                    backgroundColor: isSelected ? 'var(--bg-selected)' : 'transparent',
                    color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                    boxShadow: isSelected ? 'var(--shadow-card)' : undefined,
                  }}
                >
                  {isSelected && (
                    <span
                      className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full"
                      style={{ backgroundColor: 'var(--accent-cyan)' }}
                    />
                  )}
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: 'var(--border-strong)' }}
                    />
                    <span className="text-[13.5px] truncate">{project.name}</span>
                  </span>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectProject(project.id);
                      onStartProject(project.id);
                    }}
                    title={`Start ${project.name}`}
                    aria-label={`Start ${project.name}`}
                    className="w-7 h-7 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <Play className="w-3 h-3 fill-current ml-0.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
