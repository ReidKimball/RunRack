import express, { type Request, type Response } from 'express';
import type { LauncherSettings, ServerEvent } from '../../shared/types.js';
import { saveSettings } from './config.js';
import type { ProcessManager } from './processManager.js';
import { getIdeIconPng, openFolder, openInIde } from './systemActions.js';
import type { IdePresetId } from '../../shared/types.js';

export interface RouteDeps {
  processManager: ProcessManager;
  getSettings: () => LauncherSettings;
  onSettingsUpdated: (next: LauncherSettings) => Promise<void>;
  onRescan: () => Promise<void>;
  dataDir?: string;
}

export function createApiRouter(deps: RouteDeps): express.Router {
  const router = express.Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  router.get('/projects', (_req: Request, res: Response) => {
    res.json(deps.processManager.getSnapshot());
  });

  router.post('/rescan', async (_req: Request, res: Response) => {
    try {
      await deps.onRescan();
      res.json(deps.processManager.getSnapshot());
    } catch (err) {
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

  router.post('/projects/:id/start', async (req: Request, res: Response) => {
    try {
      const project = await deps.processManager.startProject(String(req.params.id));
      res.json(project);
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
      const project = await deps.processManager.startService(
        String(req.params.id),
        String(req.params.serviceId)
      );
      res.json(project);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Service start failed' });
    }
  });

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
      res.status(500).json({ error: err instanceof Error ? err.message : 'Open folder failed' });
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
      res.status(500).json({ error: err instanceof Error ? err.message : 'Open IDE failed' });
    }
  };

  router.post('/projects/:id/open-ide', handleOpenIde);
  router.post('/projects/:id/open-vscode', handleOpenIde);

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
