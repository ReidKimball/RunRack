import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import type { LauncherSettings, RuntimeMode } from '../../shared/types.js';
import { getDefaultDataDir, loadSettings, saveSettings } from './config.js';
import { AppLogger, readAppVersion } from './diagnostics.js';
import { discoverProjects, watchRootFolders } from './discovery.js';
import { loadOverrides } from './overrides.js';
import { ProcessManager } from './processManager.js';
import { createApiRouter } from './routes.js';
import { hydrateShellPath } from './shellEnv.js';

export interface AppInstance {
  app: express.Express;
  processManager: ProcessManager;
  logger: AppLogger;
  getSettings: () => LauncherSettings;
  updateSettings: (partial: Partial<LauncherSettings>) => Promise<LauncherSettings>;
  rescan: () => Promise<void>;
  close: () => Promise<void>;
}

function resolveClientDistDir(explicitDir?: string): string {
  const candidates = [
    ...(explicitDir ? [explicitDir] : []),
    path.resolve(process.cwd(), 'client', 'dist'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'client', 'dist'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'client', 'dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return candidates[0];
}

export async function createRunRackApp(options?: {
  dataDir?: string;
  clientDistDir?: string;
  enableWatcher?: boolean;
  enableTelemetryPoll?: boolean;
  runtimeMode?: RuntimeMode;
  onSettingsChanged?: (settings: LauncherSettings) => void;
}): Promise<AppInstance> {
  hydrateShellPath();
  const dataDir = options?.dataDir ?? getDefaultDataDir();
  const runtimeMode: RuntimeMode = options?.runtimeMode ?? 'node-server';
  const logger = new AppLogger({ dataDir });
  logger.info(
    'startup',
    `Starting RunRack v${readAppVersion()} (${process.platform}/${process.arch}, runtime=${runtimeMode})`
  );

  let settings: LauncherSettings = loadSettings(dataDir);
  const processManager = new ProcessManager(
    settings,
    options?.enableTelemetryPoll ?? true,
    logger,
    dataDir
  );
  let stopWatch: () => void = () => {};

  const rescan = async () => {
    const overrides = loadOverrides(dataDir);
    const discovered = await discoverProjects(settings, overrides, logger);
    processManager.syncDiscoveredProjects(discovered);
  };

  const resetWatcher = () => {
    stopWatch();
    if (options?.enableWatcher !== false) {
      stopWatch = watchRootFolders(settings.rootFolders, () => {
        void rescan();
      });
    }
  };

  const applySettingsUpdate = async (next: LauncherSettings, shouldRescan: boolean) => {
    settings = next;
    processManager.updateSettings(settings);
    options?.onSettingsChanged?.(settings);
    if (shouldRescan) {
      resetWatcher();
      await rescan();
    } else {
      processManager.emitSnapshot();
    }
  };

  const updateSettings = async (partial: Partial<LauncherSettings>): Promise<LauncherSettings> => {
    const merged: LauncherSettings = { ...settings, ...partial };
    const saved = saveSettings(merged, dataDir);
    const foldersChanged =
      JSON.stringify(saved.rootFolders) !== JSON.stringify(settings.rootFolders) ||
      JSON.stringify(saved.ignoredFolders) !== JSON.stringify(settings.ignoredFolders);
    await applySettingsUpdate(saved, foldersChanged);
    return saved;
  };

  await rescan();
  resetWatcher();

  const app = express();
  app.use(cors());
  app.use(express.json());

  app.use(
    '/api',
    createApiRouter({
      processManager,
      getSettings: () => settings,
      dataDir,
      logger,
      runtimeMode,
      onSettingsUpdated: async (next) => {
        await applySettingsUpdate(next, true);
      },
      onRescan: rescan,
    })
  );

  const clientDist = resolveClientDistDir(options?.clientDistDir);
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^\/(?!api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return {
    app,
    processManager,
    logger,
    getSettings: () => settings,
    updateSettings,
    rescan,
    close: async () => {
      stopWatch();
      await processManager.shutdown();
    },
  };
}

const isEntrypoint = (() => {
  try {
    const currentFile = path.resolve(fileURLToPath(import.meta.url));
    const entryFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
    return currentFile.toLowerCase() === entryFile.toLowerCase();
  } catch {
    return false;
  }
})();

if (isEntrypoint) {
  const settings = loadSettings();
  const port = Number(process.env.RUNRACK_PORT ?? process.env.DEV_LAUNCHER_PORT ?? settings.port ?? 4111);

  createRunRackApp()
    .then((instance) => {
      const server = instance.app.listen(port, '127.0.0.1', () => {
        console.log(`RunRack running on http://localhost:${port}`);
      });

      const handleShutdown = async () => {
        console.log('\nShutting down RunRack and stopping active dev servers...');
        server.close();
        await instance.close();
        process.exit(0);
      };

      process.on('SIGINT', () => {
        void handleShutdown();
      });
      process.on('SIGTERM', () => {
        void handleShutdown();
      });
    })
    .catch((err) => {
      console.error('Failed to start RunRack:', err);
      process.exit(1);
    });
}
