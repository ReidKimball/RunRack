import express, { type Request, type Response } from 'express';
import type {
  DiagnosticsResponse,
  IdePresetId,
  LauncherSettings,
  RuntimeMode,
  ServerEvent,
  ServiceDefinition,
  StartConflictAction,
} from '../../shared/types.js';
import { getDefaultDataDir, saveSettings } from './config.js';
import {
  AppLogger,
  buildDiagnosticsReport,
  formatDiagnosticsMarkdown,
} from './diagnostics.js';
import { deleteProjectOverride, saveProjectOverride } from './overrides.js';
import { killPortProcess, scanListeningPorts } from './portScanner.js';
import type { ProcessManager } from './processManager.js';
import { getIdeIconPng, openFolder, openInIde, openTerminal } from './systemActions.js';

export interface RouteDeps {
  processManager: ProcessManager;
  getSettings: () => LauncherSettings;
  onSettingsUpdated: (next: LauncherSettings) => Promise<void>;
  onRescan: () => Promise<void>;
  dataDir?: string;
  logger?: AppLogger;
  runtimeMode?: RuntimeMode;
}

export function createApiRouter(deps: RouteDeps): express.Router {
  const router = express.Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  router.get('/diagnostics', (_req: Request, res: Response) => {
    try {
      const dataDir = deps.dataDir ?? getDefaultDataDir();
      const logger = deps.logger ?? new AppLogger({ dataDir });
      const snapshot = deps.processManager.getSnapshot();
      const report = buildDiagnosticsReport({
        snapshot,
        dataDir,
        runtimeMode: deps.runtimeMode ?? 'node-server',
        logger,
      });
      const payload: DiagnosticsResponse = {
        report,
        markdown: formatDiagnosticsMarkdown(report),
      };
      res.json(payload);
    } catch (err) {
      deps.logger?.error('routes', 'Diagnostics generation failed', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Diagnostics failed',
      });
    }
  });

  router.get('/projects', (_req: Request, res: Response) => {
    res.json(deps.processManager.getSnapshot());
  });

  router.post('/rescan', async (_req: Request, res: Response) => {
    try {
      await deps.onRescan();
      res.json(deps.processManager.getSnapshot());
    } catch (err) {
      deps.logger?.error('routes', 'Rescan failed', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Rescan failed' });
    }
  });

  router.post('/stop-all', async (_req: Request, res: Response) => {
    try {
      const snapshot = await deps.processManager.stopAll();
      res.json(snapshot);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Stop all failed' });
    }
  });

  const parseConflictAction = (raw: unknown): StartConflictAction | undefined =>
    raw === 'stop-conflicting' || raw === 'allow-shift' ? raw : undefined;

  router.post('/projects/:id/preflight', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { serviceId?: unknown };
      const serviceId =
        typeof body.serviceId === 'string' && body.serviceId.trim()
          ? body.serviceId.trim()
          : undefined;
      const result = await deps.processManager.preflightCheck(String(req.params.id), serviceId);
      res.json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Preflight check failed' });
    }
  });

  router.post('/projects/:id/start', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { conflictAction?: unknown };
      const conflictAction = parseConflictAction(body.conflictAction);
      const { project, stoppedProjects } = await deps.processManager.startProjectWithOptions(
        String(req.params.id),
        conflictAction
      );
      res.json({ ...project, stoppedProjects });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Start failed' });
    }
  });

  router.post('/projects/:id/stop', async (req: Request, res: Response) => {
    try {
      const project = await deps.processManager.stopProject(String(req.params.id));
      res.json(project);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Stop failed' });
    }
  });

  router.post('/projects/:id/restart', async (req: Request, res: Response) => {
    try {
      const project = await deps.processManager.restartProject(String(req.params.id));
      res.json(project);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Restart failed' });
    }
  });

  router.post('/projects/:id/services/:serviceId/start', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { conflictAction?: unknown };
      const conflictAction = parseConflictAction(body.conflictAction);
      const { project, stoppedProjects } = await deps.processManager.startServiceWithOptions(
        String(req.params.id),
        String(req.params.serviceId),
        conflictAction
      );
      res.json({ ...project, stoppedProjects });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Service start failed' });
    }
  });

  router.post(
    '/projects/:id/services/:serviceId/reclaim-port',
    async (req: Request, res: Response) => {
      try {
        const { project, stoppedProjectName } = await deps.processManager.reclaimServicePort(
          String(req.params.id),
          String(req.params.serviceId)
        );
        res.json({ ...project, stoppedProjectName });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Failed to reclaim port',
        });
      }
    }
  );

  router.post('/projects/:id/services/:serviceId/stop', async (req: Request, res: Response) => {
    try {
      const project = await deps.processManager.stopService(
        String(req.params.id),
        String(req.params.serviceId)
      );
      res.json(project);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Service stop failed' });
    }
  });

  router.post('/projects/:id/services/:serviceId/restart', async (req: Request, res: Response) => {
    try {
      const project = await deps.processManager.restartService(
        String(req.params.id),
        String(req.params.serviceId)
      );
      res.json(project);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Service restart failed' });
    }
  });

  router.post(
    '/projects/:id/services/:serviceId/install-and-retry',
    async (req: Request, res: Response) => {
      try {
        const project = await deps.processManager.installDependenciesAndRetry(
          String(req.params.id),
          String(req.params.serviceId)
        );
        res.json(project);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Dependency install failed',
        });
      }
    }
  );

  router.get('/projects/:id/logs', (req: Request, res: Response) => {
    const projectId = String(req.params.id);
    const serviceId = typeof req.query.serviceId === 'string' && req.query.serviceId !== 'all'
      ? req.query.serviceId
      : undefined;
    res.json({ logs: deps.processManager.getLogs(projectId, serviceId) });
  });

  router.delete('/projects/:id/logs', (req: Request, res: Response) => {
    const projectId = String(req.params.id);
    const serviceId = typeof req.query.serviceId === 'string' && req.query.serviceId !== 'all'
      ? req.query.serviceId
      : undefined;
    deps.processManager.clearLogs(projectId, serviceId);
    res.json({ ok: true });
  });

  router.post('/projects/:id/open-folder', (req: Request, res: Response) => {
    const project = deps.processManager.getProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    try {
      openFolder(project.path);
      res.json({ ok: true });
    } catch (err) {
      deps.logger?.error('routes', `Open folder failed for ${project.id}`, err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Open folder failed' });
    }
  });

  router.post('/projects/:id/open-terminal', (req: Request, res: Response) => {
    const project = deps.processManager.getProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    try {
      const { label } = openTerminal(project.path);
      res.json({ ok: true, label });
    } catch (err) {
      deps.logger?.error('routes', `Open terminal failed for ${project.id}`, err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Open terminal failed' });
    }
  });

  const handleOpenIde = (req: Request, res: Response) => {
    const project = deps.processManager.getProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    try {
      const { label } = openInIde(project.path, deps.getSettings());
      res.json({ ok: true, label });
    } catch (err) {
      deps.logger?.error('routes', `Open IDE failed for ${project.id}`, err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Open IDE failed' });
    }
  };

  router.post('/projects/:id/open-ide', handleOpenIde);
  router.post('/projects/:id/open-vscode', handleOpenIde);

  router.get('/ports', async (_req: Request, res: Response) => {
    try {
      const managed = deps.processManager.getManagedRootPids();
      const ports = await scanListeningPorts(managed);
      res.json({ ports });
    } catch (err) {
      deps.logger?.error('routes', 'Port scan failed', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Port scan failed' });
    }
  });

  router.post('/ports/:pid/kill', async (req: Request, res: Response) => {
    const pid = Number(req.params.pid);
    try {
      await killPortProcess(pid);
      res.json({ ok: true });
    } catch (err) {
      deps.logger?.error('routes', `Kill port process ${pid} failed`, err);
      res.status(400).json({ error: err instanceof Error ? err.message : 'Kill process failed' });
    }
  });

  router.put('/projects/:id/services', async (req: Request, res: Response) => {
    const project = deps.processManager.getProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    try {
      const body = req.body as { services?: Array<Partial<ServiceDefinition>> };
      if (!Array.isArray(body.services)) {
        res.status(400).json({ error: 'services array is required' });
        return;
      }
      saveProjectOverride(project.path, body.services, deps.dataDir);
      await deps.onRescan();
      res.json(deps.processManager.getSnapshot());
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Save services failed' });
    }
  });

  router.delete('/projects/:id/services/overrides', async (req: Request, res: Response) => {
    const project = deps.processManager.getProject(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    try {
      deleteProjectOverride(project.path, deps.dataDir);
      await deps.onRescan();
      res.json(deps.processManager.getSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Reset overrides failed' });
    }
  });

  router.get('/ide-icon/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id) as IdePresetId;
    try {
      const png = await getIdeIconPng(id, deps.getSettings());
      if (!png) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', id === 'custom' ? 'no-cache' : 'public, max-age=86400');
      res.send(png);
    } catch {
      res.status(404).end();
    }
  });

  router.get('/settings', (_req: Request, res: Response) => {
    res.json(deps.getSettings());
  });

  router.put('/settings', async (req: Request, res: Response) => {
    try {
      const current = deps.getSettings();
      const body = req.body as Partial<LauncherSettings>;
      const next: LauncherSettings = {
        rootFolders: Array.isArray(body.rootFolders) ? body.rootFolders : current.rootFolders,
        ignoredFolders: Array.isArray(body.ignoredFolders)
          ? body.ignoredFolders
          : current.ignoredFolders,
        port: typeof body.port === 'number' ? body.port : current.port,
        idePreset: body.idePreset ?? current.idePreset,
        customIdeName:
          typeof body.customIdeName === 'string' ? body.customIdeName : current.customIdeName,
        customIdeCommand:
          typeof body.customIdeCommand === 'string'
            ? body.customIdeCommand
            : current.customIdeCommand,
        launchAtLogin:
          typeof body.launchAtLogin === 'boolean' ? body.launchAtLogin : current.launchAtLogin,
        portConflictPolicy: body.portConflictPolicy ?? current.portConflictPolicy,
      };
      const saved = saveSettings(next, deps.dataDir);
      await deps.onSettingsUpdated(saved);
      res.json(deps.processManager.getSnapshot());
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid settings' });
    }
  });

  router.get('/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (evt: ServerEvent) => {
      res.write(`data: ${JSON.stringify(evt)}\n\n`);
    };

    writeEvent({ type: 'snapshot', data: deps.processManager.getSnapshot() });

    const onEvent = (evt: ServerEvent) => {
      writeEvent(evt);
    };
    deps.processManager.on('event', onEvent);

    const heartbeat = setInterval(() => {
      res.write(': heartbeat\n\n');
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      deps.processManager.off('event', onEvent);
      res.end();
    });
  });

  return router;
}
