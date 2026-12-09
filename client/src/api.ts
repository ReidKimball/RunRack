import type {
  DiagnosticsResponse,
  LauncherSettings,
  ListeningPort,
  LogEntry,
  PreflightCheckResult,
  ProjectState,
  ServerEvent,
  ServiceDefinition,
  SnapshotPayload,
  StartConflictAction,
} from '../../shared/types';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const api = {
  getProjects: () => apiJson<SnapshotPayload>('/api/projects'),
  rescan: () => apiJson<SnapshotPayload>('/api/rescan', { method: 'POST' }),
  stopAll: () => apiJson<SnapshotPayload>('/api/stop-all', { method: 'POST' }),

  preflightStart: (projectId: string, serviceId?: string) =>
    apiJson<PreflightCheckResult>(`/api/projects/${encodeURIComponent(projectId)}/preflight`, {
      method: 'POST',
      body: JSON.stringify(serviceId ? { serviceId } : {}),
    }),

  startProject: (id: string, conflictAction?: StartConflictAction) =>
    apiJson<ProjectState & { stoppedProjects?: Array<{ id: string; name: string }> }>(
      `/api/projects/${encodeURIComponent(id)}/start`,
      {
        method: 'POST',
        body: JSON.stringify(conflictAction ? { conflictAction } : {}),
      }
    ),
  stopProject: (id: string) =>
    apiJson<ProjectState>(`/api/projects/${encodeURIComponent(id)}/stop`, { method: 'POST' }),
  restartProject: (id: string) =>
    apiJson<ProjectState>(`/api/projects/${encodeURIComponent(id)}/restart`, { method: 'POST' }),

  startService: (projectId: string, serviceId: string, conflictAction?: StartConflictAction) =>
    apiJson<ProjectState & { stoppedProjects?: Array<{ id: string; name: string }> }>(
      `/api/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}/start`,
      {
        method: 'POST',
        body: JSON.stringify(conflictAction ? { conflictAction } : {}),
      }
    ),
  reclaimServicePort: (projectId: string, serviceId: string) =>
    apiJson<ProjectState & { stoppedProjectName?: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}/reclaim-port`,
      { method: 'POST' }
    ),
  stopService: (projectId: string, serviceId: string) =>
    apiJson<ProjectState>(
      `/api/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}/stop`,
      { method: 'POST' }
    ),
  restartService: (projectId: string, serviceId: string) =>
    apiJson<ProjectState>(
      `/api/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}/restart`,
      { method: 'POST' }
    ),
  installAndRetryService: (projectId: string, serviceId: string) =>
    apiJson<ProjectState>(
      `/api/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}/install-and-retry`,
      { method: 'POST' }
    ),

  getLogs: (projectId: string, serviceId?: string) => {
    const query = serviceId && serviceId !== 'all' ? `?serviceId=${encodeURIComponent(serviceId)}` : '';
    return apiJson<{ logs: LogEntry[] }>(`/api/projects/${encodeURIComponent(projectId)}/logs${query}`);
  },
  clearLogs: (projectId: string, serviceId?: string) => {
    const query = serviceId && serviceId !== 'all' ? `?serviceId=${encodeURIComponent(serviceId)}` : '';
    return apiJson<{ ok: boolean }>(`/api/projects/${encodeURIComponent(projectId)}/logs${query}`, {
      method: 'DELETE',
    });
  },

  openFolder: (projectId: string) =>
    apiJson<{ ok: boolean }>(`/api/projects/${encodeURIComponent(projectId)}/open-folder`, {
      method: 'POST',
    }),
  openTerminal: (projectId: string) =>
    apiJson<{ ok: boolean; label: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/open-terminal`,
      {
        method: 'POST',
      }
    ),
  openIde: (projectId: string) =>
    apiJson<{ ok: boolean; label: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/open-ide`,
      {
        method: 'POST',
      }
    ),

  updateSettings: (settings: Partial<LauncherSettings>) =>
    apiJson<SnapshotPayload>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  getPorts: () => apiJson<{ ports: ListeningPort[] }>('/api/ports'),
  killPort: (pid: number) =>
    apiJson<{ ok: boolean }>(`/api/ports/${encodeURIComponent(String(pid))}/kill`, {
      method: 'POST',
    }),

  getDiagnostics: () => apiJson<DiagnosticsResponse>('/api/diagnostics'),

  saveProjectServices: (projectId: string, services: Array<Partial<ServiceDefinition>>) =>
    apiJson<SnapshotPayload>(`/api/projects/${encodeURIComponent(projectId)}/services`, {
      method: 'PUT',
      body: JSON.stringify({ services }),
    }),
  resetProjectServices: (projectId: string) =>
    apiJson<SnapshotPayload>(
      `/api/projects/${encodeURIComponent(projectId)}/services/overrides`,
      { method: 'DELETE' }
    ),
};

export function subscribeToEvents(
  onEvent: (event: ServerEvent) => void,
  onConnectionChange?: (connected: boolean) => void
): () => void {
  let es: EventSource | null = null;
  let closed = false;
  let retryTimer: number | null = null;

  const connect = () => {
    if (closed) return;
    es = new EventSource('/api/events');
    es.onopen = () => {
      onConnectionChange?.(true);
    };
    es.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data) as ServerEvent;
        onEvent(parsed);
      } catch {
        // ignore malformed frames
      }
    };
    es.onerror = () => {
      onConnectionChange?.(false);
      es?.close();
      es = null;
      if (!closed) {
        retryTimer = window.setTimeout(connect, 2000);
      }
    };
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    es?.close();
  };
}
