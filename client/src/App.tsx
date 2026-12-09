import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  IdeOption,
  LauncherSettings,
  LogEntry,
  PreflightCheckResult,
  ProjectState,
  ServiceDefinition,
  ServiceState,
} from '../../shared/types';
import { api, subscribeToEvents } from './api';
import { CommandPalette } from './components/CommandPalette';
import { FeedbackModal, type FeedbackTab } from './components/FeedbackModal';
import { PortConflictModal } from './components/PortConflictModal';
import { ProjectStage } from './components/ProjectStage';
import { ServiceEditorModal } from './components/ServiceEditorModal';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';

const THEME_STORAGE_KEY = 'runrack-theme';
const LEGACY_THEME_STORAGE_KEY = 'dev-launcher-theme';

function getInitialTheme(): 'dark' | 'light' {
  try {
    const saved =
      window.localStorage.getItem(THEME_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage errors
  }
  return 'dark';
}

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [projects, setProjects] = useState<ProjectState[]>([]);
  const [settings, setSettings] = useState<LauncherSettings | null>(null);
  const [availableIdes, setAvailableIdes] = useState<IdeOption[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [activeLogTab, setActiveLogTab] = useState<string>('all');
  const [logsByProject, setLogsByProject] = useState<Record<string, LogEntry[]>>({});
  const [busyKeys, setBusyKeys] = useState<Set<string>>(new Set());
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackTab, setFeedbackTab] = useState<FeedbackTab>('feedback');
  const [editingProject, setEditingProject] = useState<ProjectState | null>(null);
  const [pendingConflict, setPendingConflict] = useState<PreflightCheckResult | null>(null);
  const [conflictResolving, setConflictResolving] = useState(false);
  const [connected, setConnected] = useState(true);
  const [toast, setToast] = useState<{ message: string; kind: 'error' | 'info' } | null>(null);

  // Sync theme attribute + browser theme-color meta
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#0B0E13' : '#F6F6F4');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Live SSE subscription
  useEffect(() => {
    const unsubscribe = subscribeToEvents(
      (evt) => {
        if (evt.type === 'snapshot') {
          setProjects(evt.data.projects);
          setSettings(evt.data.settings);
          setAvailableIdes(evt.data.availableIdes ?? []);
          setSelectedProjectId((current) => {
            if (current && evt.data.projects.some((p) => p.id === current)) return current;
            const firstRunning = evt.data.projects.find((p) => p.runningCount > 0);
            return firstRunning?.id ?? evt.data.projects[0]?.id ?? null;
          });
        } else if (evt.type === 'project-update') {
          setProjects((prev) => {
            const exists = prev.some((p) => p.id === evt.data.id);
            if (!exists) return [...prev, evt.data];
            return prev.map((p) => (p.id === evt.data.id ? evt.data : p));
          });
        } else if (evt.type === 'log') {
          const entry = evt.data;
          setLogsByProject((prev) => {
            const list = prev[entry.projectId] ?? [];
            const next = [...list, entry];
            if (next.length > 500) next.splice(0, next.length - 500);
            return { ...prev, [entry.projectId]: next };
          });
        } else if (evt.type === 'logs-cleared') {
          const { projectId, serviceId } = evt.data;
          setLogsByProject((prev) => {
            if (!serviceId) return { ...prev, [projectId]: [] };
            return {
              ...prev,
              [projectId]: (prev[projectId] ?? []).filter((l) => l.serviceId !== serviceId),
            };
          });
        }
      },
      (isConnected) => setConnected(isConnected)
    );
    return unsubscribe;
  }, []);

  // Fetch buffered logs whenever selected project changes
  useEffect(() => {
    if (!selectedProjectId) return;
    setActiveLogTab('all');
    let cancelled = false;
    api
      .getLogs(selectedProjectId)
      .then(({ logs }) => {
        if (!cancelled) {
          setLogsByProject((prev) => ({ ...prev, [selectedProjectId]: logs }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedProjectId]);

  const showToast = useCallback((message: string, kind: 'error' | 'info' = 'info') => {
    setToast({ message, kind });
    window.setTimeout(
      () => setToast((cur) => (cur?.message === message ? null : cur)),
      kind === 'error' ? 4000 : 2200
    );
  }, []);

  const showError = useCallback(
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Action failed';
      showToast(msg, 'error');
    },
    [showToast]
  );

  const withBusy = useCallback(
    async (key: string, fn: () => Promise<unknown>) => {
      setBusyKeys((prev) => new Set(prev).add(key));
      try {
        await fn();
      } catch (err) {
        showError(err);
      } finally {
        setBusyKeys((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [showError]
  );

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  const selectedLogs = selectedProjectId ? logsByProject[selectedProjectId] ?? [] : [];

  const notifyStoppedProjects = useCallback(
    (stopped?: Array<{ id: string; name: string }>) => {
      if (!stopped || stopped.length === 0) return;
      const names = stopped.map((p) => p.name).join(', ');
      showToast(`Stopped ${names} to free colliding port${stopped.length > 1 ? 's' : ''}`, 'info');
    },
    [showToast]
  );

  const startWithPreflight = useCallback(
    (projectId: string, serviceId?: string) => {
      const busyKey = serviceId ? `service:${projectId}:${serviceId}` : `project:${projectId}`;
      const policy = settings?.portConflictPolicy ?? 'ask';

      void withBusy(busyKey, async () => {
        if (policy === 'allow-shift') {
          if (serviceId) {
            await api.startService(projectId, serviceId, 'allow-shift');
          } else {
            await api.startProject(projectId, 'allow-shift');
          }
          return;
        }

        const preflight = await api.preflightStart(projectId, serviceId);
        if (preflight.conflicts.length === 0) {
          if (serviceId) {
            await api.startService(projectId, serviceId, 'allow-shift');
          } else {
            await api.startProject(projectId, 'allow-shift');
          }
          return;
        }

        const hasExternalConflict = preflight.conflicts.some((c) => c.holder.kind === 'external');
        if (policy === 'auto-stop' && !hasExternalConflict) {
          const res = serviceId
            ? await api.startService(projectId, serviceId, 'stop-conflicting')
            : await api.startProject(projectId, 'stop-conflicting');
          notifyStoppedProjects(res.stoppedProjects);
          return;
        }

        // 'ask' policy, or 'auto-stop' with an external OS process -> prompt user
        setPendingConflict(preflight);
      });
    },
    [settings?.portConflictPolicy, withBusy, notifyStoppedProjects]
  );

  const handleResolvePendingConflict = async (action: 'stop-conflicting' | 'allow-shift') => {
    const current = pendingConflict;
    if (!current) return;
    setConflictResolving(true);
    try {
      const res = current.serviceId
        ? await api.startService(current.projectId, current.serviceId, action)
        : await api.startProject(current.projectId, action);
      setPendingConflict(null);
      if (action === 'stop-conflicting') {
        notifyStoppedProjects(res.stoppedProjects);
      }
    } catch (err) {
      showError(err);
    } finally {
      setConflictResolving(false);
    }
  };

  const handleStartProject = (id: string) => {
    startWithPreflight(id);
  };

  const handleStopProject = (id: string) => {
    void withBusy(`project:${id}`, () => api.stopProject(id));
  };

  const handleRestartProject = (id: string) => {
    void withBusy(`project:${id}`, () => api.restartProject(id));
  };

  const handleStopAll = () => {
    void withBusy('__stop_all__', () => api.stopAll());
  };

  const handleToggleService = (projectId: string, service: ServiceState) => {
    const active = service.status === 'running' || service.status === 'starting';
    if (active) {
      void withBusy(`service:${projectId}:${service.id}`, () =>
        api.stopService(projectId, service.id)
      );
    } else {
      startWithPreflight(projectId, service.id);
    }
  };

  const handleRestartService = (projectId: string, service: ServiceState) => {
    void withBusy(`service:${projectId}:${service.id}`, () =>
      api.restartService(projectId, service.id)
    );
  };

  const handleKillConflictAndRetry = (projectId: string, service: ServiceState) => {
    const conflict = service.portConflict;
    if (!conflict?.pid && !conflict?.projectId) return;
    void withBusy(`service:${projectId}:${service.id}`, async () => {
      if (conflict.projectId) {
        await api.stopProject(conflict.projectId);
      } else if (conflict.pid) {
        await api.killPort(conflict.pid);
      }
      await api.startService(projectId, service.id, 'allow-shift');
      showToast(`Freed port :${conflict.port} and restarted ${service.name}`, 'info');
    });
  };

  const handleReclaimPort = (projectId: string, service: ServiceState) => {
    const expectedPort = service.portDrift?.expectedPort;
    void withBusy(`service:${projectId}:${service.id}`, async () => {
      const res = await api.reclaimServicePort(projectId, service.id);
      const portLabel = expectedPort ? `:${expectedPort}` : 'its expected port';
      showToast(
        res.stoppedProjectName
          ? `Stopped ${res.stoppedProjectName} and restarted ${service.name} on ${portLabel}`
          : `Restarted ${service.name} on ${portLabel}`,
        'info'
      );
    });
  };

  const handleInstallAndRetry = (projectId: string, service: ServiceState) => {
    const cmd = service.missingDependency?.installCommand;
    void withBusy(`service:${projectId}:${service.id}`, async () => {
      await api.installAndRetryService(projectId, service.id);
      showToast(
        cmd ? `Running "${cmd}" for ${service.name}…` : `Installing dependencies for ${service.name}…`,
        'info'
      );
    });
  };

  const handleSaveProjectServices = async (
    projectId: string,
    services: Array<Partial<ServiceDefinition>>
  ) => {
    const snap = await api.saveProjectServices(projectId, services);
    setProjects(snap.projects);
    setSettings(snap.settings);
    setAvailableIdes(snap.availableIdes ?? []);
    showToast('Saved custom services', 'info');
  };

  const handleResetProjectServices = async (projectId: string) => {
    const snap = await api.resetProjectServices(projectId);
    setProjects(snap.projects);
    setSettings(snap.settings);
    setAvailableIdes(snap.availableIdes ?? []);
    showToast('Restored auto-detected services', 'info');
  };

  const handleClearLogs = () => {
    if (!selectedProjectId) return;
    void api.clearLogs(selectedProjectId, activeLogTab === 'all' ? undefined : activeLogTab);
  };

  const handleOpenFolder = (id: string) => {
    const isMac = /mac/i.test(navigator.platform || navigator.userAgent);
    void api
      .openFolder(id)
      .then(() => showToast(isMac ? 'Opened folder in Finder' : 'Opened folder in Explorer', 'info'))
      .catch(showError);
  };

  const handleOpenTerminal = (id: string) => {
    void api
      .openTerminal(id)
      .then((res) => showToast(`Opened ${res.label || 'Terminal'}`, 'info'))
      .catch(showError);
  };

  const activeIdeMeta = useMemo(() => {
    if (!settings) return { label: 'VS Code', iconUrl: undefined as string | undefined };
    if (settings.idePreset === 'custom') {
      const cmd = settings.customIdeCommand?.trim();
      return {
        label: settings.customIdeName?.trim() || 'Custom IDE',
        iconUrl: cmd ? `/api/ide-icon/custom?v=${encodeURIComponent(cmd)}` : undefined,
      };
    }
    const found = availableIdes.find((i) => i.id === settings.idePreset);
    return {
      label: found?.label ?? 'VS Code',
      iconUrl: found?.iconUrl,
    };
  }, [settings, availableIdes]);

  const handleOpenIde = (id: string) => {
    void api
      .openIde(id)
      .then((res) => showToast(`Opening in ${res.label || activeIdeMeta.label}…`, 'info'))
      .catch(showError);
  };

  const handleSaveSettings = async (next: LauncherSettings) => {
    const snap = await api.updateSettings(next);
    setProjects(snap.projects);
    setSettings(snap.settings);
    setAvailableIdes(snap.availableIdes ?? []);
  };

  const handleRescan = async () => {
    const snap = await api.rescan();
    setProjects(snap.projects);
    setSettings(snap.settings);
    setAvailableIdes(snap.availableIdes ?? []);
  };

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <TopBar
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onOpenFeedback={() => {
          setFeedbackTab('feedback');
          setFeedbackOpen(true);
        }}
        onOpenSettings={() => {
          setSettingsTab('general');
          setSettingsOpen(true);
        }}
      />

      {!connected && (
        <div
          className="px-4 py-1.5 text-xs text-center border-b"
          style={{
            backgroundColor: 'var(--accent-red-soft)',
            borderColor: 'var(--accent-red-border)',
            color: 'var(--accent-red)',
          }}
        >
          Reconnecting to local RunRack daemon…
        </div>
      )}

      {toast && (
        <div
          className="fixed bottom-4 right-4 z-50 px-3.5 py-2 rounded-lg border text-xs font-medium"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor:
              toast.kind === 'error'
                ? 'var(--accent-red-border)'
                : 'var(--accent-emerald-border)',
            color: toast.kind === 'error' ? 'var(--accent-red)' : 'var(--accent-emerald)',
            boxShadow: 'var(--shadow-modal)',
          }}
        >
          {toast.message}
        </div>
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar
          projects={projects}
          selectedProjectId={selectedProjectId}
          busyKeys={busyKeys}
          onSelectProject={setSelectedProjectId}
          onStartProject={handleStartProject}
          onStopAll={handleStopAll}
        />

        <ProjectStage
          project={selectedProject}
          ideLabel={activeIdeMeta.label}
          ideIconUrl={activeIdeMeta.iconUrl}
          logs={selectedLogs}
          activeLogTab={activeLogTab}
          busyKeys={busyKeys}
          onSelectLogTab={setActiveLogTab}
          onClearLogs={handleClearLogs}
          onStartProject={handleStartProject}
          onStopProject={handleStopProject}
          onRestartProject={handleRestartProject}
          onToggleService={handleToggleService}
          onRestartService={handleRestartService}
          onKillConflictAndRetry={handleKillConflictAndRetry}
          onReclaimPort={handleReclaimPort}
          onInstallAndRetry={handleInstallAndRetry}
          onOpenFolder={handleOpenFolder}
          onOpenTerminal={handleOpenTerminal}
          onOpenIde={handleOpenIde}
          onEditServices={(proj) => setEditingProject(proj)}
        />
      </div>

      <CommandPalette
        open={paletteOpen}
        projects={projects}
        onClose={() => setPaletteOpen(false)}
        onSelectProject={setSelectedProjectId}
        onStartProject={handleStartProject}
        onStopProject={handleStopProject}
        onOpenActivePorts={() => {
          setSettingsTab('ports');
          setSettingsOpen(true);
        }}
        onOpenFeedback={(tab) => {
          setFeedbackTab(tab);
          setFeedbackOpen(true);
        }}
      />

      <FeedbackModal
        open={feedbackOpen}
        initialTab={feedbackTab}
        onClose={() => setFeedbackOpen(false)}
        onNotify={showToast}
      />

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        settings={settings}
        availableIdes={availableIdes}
        projectCount={projects.length}
        onClose={() => setSettingsOpen(false)}
        onSaveSettings={handleSaveSettings}
        onRescan={handleRescan}
      />

      <ServiceEditorModal
        open={editingProject !== null}
        project={editingProject}
        onClose={() => setEditingProject(null)}
        onSave={handleSaveProjectServices}
        onReset={handleResetProjectServices}
      />

      <PortConflictModal
        conflict={pendingConflict}
        busy={conflictResolving}
        onStopConflictingAndStart={() => void handleResolvePendingConflict('stop-conflicting')}
        onKeepAndStart={() => void handleResolvePendingConflict('allow-shift')}
        onCancel={() => setPendingConflict(null)}
      />
    </div>
  );
}

export default App;
