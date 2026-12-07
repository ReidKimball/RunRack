import { useEffect, useMemo, useRef, useState } from 'react';
import { Bug, Megaphone, Play, Radio, Search, Square } from 'lucide-react';
import type { ProjectState } from '../../../shared/types';

interface CommandPaletteProps {
  open: boolean;
  projects: ProjectState[];
  onClose: () => void;
  onSelectProject: (id: string) => void;
  onStartProject: (id: string) => void;
  onStopProject: (id: string) => void;
  onOpenActivePorts: () => void;
  onOpenFeedback: (tab: 'feedback' | 'bug') => void;
}

export function CommandPalette({
  open,
  projects,
  onClose,
  onSelectProject,
  onStartProject,
  onStopProject,
  onOpenActivePorts,
  onOpenFeedback,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...projects].sort((a, b) => {
      if (a.runningCount > 0 && b.runningCount === 0) return -1;
      if (a.runningCount === 0 && b.runningCount > 0) return 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    if (!q) return sorted;
    return sorted.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.stackBadges.some((b) => b.toLowerCase().includes(q)) ||
        p.displayPath.toLowerCase().includes(q)
    );
  }, [projects, query]);

  const showPortsAction = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q.length > 0 && ('ports'.includes(q) || 'kill'.includes(q) || 'rogue'.includes(q) || q.includes('port'));
  }, [query]);

  const showFeedbackAction = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (
      q.length >= 2 &&
      ('feedback'.includes(q) ||
        'feature'.includes(q) ||
        'idea'.includes(q) ||
        'wish'.includes(q) ||
        q.includes('feedback') ||
        q.includes('feature') ||
        q.includes('idea') ||
        q.includes('wish'))
    );
  }, [query]);

  const showBugAction = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (
      q.length >= 2 &&
      ('feedback'.includes(q) ||
        'bug'.includes(q) ||
        'issue'.includes(q) ||
        'report'.includes(q) ||
        'diagnostics'.includes(q) ||
        q.includes('feedback') ||
        q.includes('bug') ||
        q.includes('issue') ||
        q.includes('report') ||
        q.includes('diagnostics'))
    );
  }, [query]);

  const quickActions = useMemo(() => {
    const actions: Array<{
      id: 'ports' | 'feedback' | 'bug';
      label: string;
      onSelect: () => void;
    }> = [];
    if (showPortsAction) {
      actions.push({
        id: 'ports',
        label: 'Inspect Active Ports & Kill Rogue Processes',
        onSelect: () => {
          onClose();
          onOpenActivePorts();
        },
      });
    }
    if (showFeedbackAction) {
      actions.push({
        id: 'feedback',
        label: 'Share Feedback / Feature Idea',
        onSelect: () => {
          onClose();
          onOpenFeedback('feedback');
        },
      });
    }
    if (showBugAction) {
      actions.push({
        id: 'bug',
        label: 'Report a Bug / Copy Diagnostics',
        onSelect: () => {
          onClose();
          onOpenFeedback('bug');
        },
      });
    }
    return actions;
  }, [
    showPortsAction,
    showFeedbackAction,
    showBugAction,
    onClose,
    onOpenActivePorts,
    onOpenFeedback,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const maxIndex =
    filtered.length > 0 ? filtered.length - 1 : Math.max(0, quickActions.length - 1);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(maxIndex, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered.length === 0 && quickActions.length > 0) {
        const targetAction = quickActions[activeIndex] ?? quickActions[0];
        targetAction.onSelect();
        return;
      }
      if (filtered[activeIndex]) {
        const target = filtered[activeIndex];
        onSelectProject(target.id);
        if (e.shiftKey && target.runningCount === 0) {
          onStartProject(target.id);
        }
        onClose();
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div
          className="flex items-center gap-2.5 px-4 h-12 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to or launch a project…"
            className="w-full bg-transparent outline-none text-sm"
            style={{ color: 'var(--text-primary)' }}
          />
          <kbd
            className="px-1.5 py-0.5 rounded text-[11px] font-mono border shrink-0"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            Esc
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {quickActions.map((action, idx) => {
            const highlighted = filtered.length === 0 && idx === activeIndex;
            return (
              <button
                key={action.id}
                type="button"
                onMouseEnter={() => {
                  if (filtered.length === 0) setActiveIndex(idx);
                }}
                onClick={action.onSelect}
                className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors text-left border"
                style={{
                  backgroundColor: 'var(--accent-cyan-soft)',
                  borderColor: highlighted ? 'var(--accent-cyan-border)' : 'transparent',
                  color: 'var(--accent-cyan)',
                }}
              >
                <span className="flex items-center gap-2.5 text-sm font-medium">
                  {action.id === 'ports' ? (
                    <Radio className="w-4 h-4 shrink-0" />
                  ) : action.id === 'feedback' ? (
                    <Megaphone className="w-4 h-4 shrink-0" />
                  ) : (
                    <Bug className="w-4 h-4 shrink-0" />
                  )}
                  <span>{action.label}</span>
                </span>
                <span className="text-[11px] font-mono">Open</span>
              </button>
            );
          })}
          {filtered.length === 0 && quickActions.length === 0 ? (
            <div className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No matching projects
            </div>
          ) : (
            filtered.map((project, idx) => {
              const active = idx === activeIndex;
              const running = project.runningCount > 0;
              return (
                <div
                  key={project.id}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onSelectProject(project.id);
                    onClose();
                  }}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--bg-selected)' : 'transparent',
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: running
                          ? 'var(--accent-emerald)'
                          : 'var(--border-strong)',
                      }}
                    />
                    <span
                      className="text-sm font-medium truncate"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {project.name}
                    </span>
                    {project.stackBadges.length > 0 && (
                      <span className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                        {project.stackBadges.join(' · ')}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectProject(project.id);
                      if (running) onStopProject(project.id);
                      else onStartProject(project.id);
                      onClose();
                    }}
                    className="h-7 px-2.5 rounded-md text-xs font-medium border inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    style={
                      running
                        ? {
                            backgroundColor: 'var(--accent-red-soft)',
                            borderColor: 'var(--accent-red-border)',
                            color: 'var(--accent-red)',
                          }
                        : {
                            backgroundColor: 'var(--accent-emerald-soft)',
                            borderColor: 'var(--accent-emerald-border)',
                            color: 'var(--accent-emerald)',
                          }
                    }
                  >
                    {running ? (
                      <>
                        <Square className="w-2.5 h-2.5 fill-current" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-2.5 h-2.5 fill-current" />
                        <span>Start</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div
          className="px-4 py-2 border-t flex items-center justify-between text-[11px]"
          style={{
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          <span>Enter to open · Shift+Enter to start · Type &ldquo;ports&rdquo; to kill rogue ports</span>
          <span>
            {filtered.length} {filtered.length === 1 ? 'project' : 'projects'}
          </span>
        </div>
      </div>
    </div>
  );
}
