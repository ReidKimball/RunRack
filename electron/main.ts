import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, Menu, nativeImage, shell, Tray } from 'electron';
import type { ServerEvent } from '../shared/types.js';
import { getDefaultDataDir, loadSettings, migrateLegacyDataFiles } from '../server/src/config.js';
import { createRunRackApp, type AppInstance } from '../server/src/index.js';
import { hydrateShellPath } from '../server/src/shellEnv.js';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let appInstance: AppInstance | null = null;
let httpServer: http.Server | null = null;
let isQuitting = false;
let boundPort = 4111;

function resolveAssetPath(...segments: string[]): string {
  const candidates = [
    path.join(process.resourcesPath ?? '', 'app.asar.unpacked', ...segments),
    path.join(app.getAppPath(), ...segments),
    path.resolve(process.cwd(), ...segments),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return candidates[1];
}

function getDataDir(): string {
  if (!app.isPackaged) {
    return getDefaultDataDir();
  }
  const userData = app.getPath('userData');
  const legacyAppData = path.join(app.getPath('appData'), 'Dev Launcher');
  migrateLegacyDataFiles(legacyAppData, userData);
  return userData;
}

function applyLoginItem(enabled: boolean): void {
  if (!app.isPackaged) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      args: ['--hidden'],
    });
  } catch {
    // Ignore unsupported OS login item errors
  }
}

function installMacAppMenu(): void {
  if (process.platform !== 'darwin') return;
  const menu = Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        {
          label: 'Quit RunRack',
          accelerator: 'Command+Q',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'close' }],
    },
  ]);
  Menu.setApplicationMenu(menu);
}

function updateTrayMenu(): void {
  if (!tray || !appInstance) return;
  const snap = appInstance.processManager.getSnapshot();
  const runningServices = snap.totalRunningServices;
  const runningProjects = snap.totalRunningProjects;
  const settings = appInstance.getSettings();

  const statusText =
    runningServices > 0
      ? `${runningProjects} project${runningProjects === 1 ? '' : 's'} · ${runningServices} server${runningServices === 1 ? '' : 's'} running`
      : 'No active servers';

  tray.setToolTip(
    runningServices > 0 ? `RunRack · ${runningServices} running` : 'RunRack'
  );

  const menu = Menu.buildFromTemplate([
    {
      label: 'Open RunRack',
      click: () => showMainWindow(),
    },
    { type: 'separator' },
    {
      label: statusText,
      enabled: false,
    },
    {
      label: 'Stop All Servers',
      enabled: runningServices > 0,
      click: () => {
        void appInstance?.processManager.stopAll();
      },
    },
    { type: 'separator' },
    {
      label: 'Launch at Login',
      type: 'checkbox',
      checked: Boolean(settings.launchAtLogin),
      click: (item) => {
        void appInstance?.updateSettings({ launchAtLogin: item.checked });
      },
    },
    { type: 'separator' },
    {
      label: 'Quit RunRack',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function showMainWindow(): void {
  if (process.platform === 'darwin') {
    app.dock?.show();
  }
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createMainWindow(): void {
  const iconPath = resolveAssetPath('build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 920,
    minHeight: 600,
    title: 'RunRack',
    backgroundColor: '#0B0E13',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: process.platform !== 'darwin',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (process.platform !== 'darwin') {
    mainWindow.removeMenu();
  }

  // Open localhost project links & external URLs in the OS default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (!process.argv.includes('--hidden')) {
      mainWindow?.show();
    }
  });

  void mainWindow.loadURL(`http://127.0.0.1:${boundPort}`);
}

function createSystemTray(): void {
  const trayIconPath = resolveAssetPath('build', 'tray-icon.png');
  const traySize = process.platform === 'darwin' ? 18 : 16;
  const icon = fs.existsSync(trayIconPath)
    ? nativeImage.createFromPath(trayIconPath).resize({ width: traySize, height: traySize })
    : nativeImage.createEmpty();

  tray = new Tray(icon);
  tray.setToolTip('RunRack');
  if (process.platform !== 'darwin') {
    tray.on('click', () => {
      if (mainWindow?.isVisible()) {
        mainWindow.focus();
      } else {
        showMainWindow();
      }
    });
  }
  tray.on('double-click', () => showMainWindow());
  updateTrayMenu();
}

async function startBackendServer(): Promise<number> {
  const dataDir = getDataDir();
  const settings = loadSettings(dataDir);
  const preferredPort = Number(
    process.env.RUNRACK_PORT ?? process.env.DEV_LAUNCHER_PORT ?? settings.port ?? 4111
  );
  const clientDistDir = path.join(app.getAppPath(), 'client', 'dist');

  appInstance = await createRunRackApp({
    dataDir,
    runtimeMode: app.isPackaged ? 'electron-packaged' : 'electron-dev',
    clientDistDir: fs.existsSync(path.join(clientDistDir, 'index.html'))
      ? clientDistDir
      : undefined,
    onSettingsChanged: (next) => {
      applyLoginItem(Boolean(next.launchAtLogin));
      updateTrayMenu();
    },
  });

  appInstance.processManager.on('event', (evt: ServerEvent) => {
    if (evt.type === 'snapshot' || evt.type === 'project-update') {
      updateTrayMenu();
    }
  });

  const listenOnPort = (port: number): Promise<number> =>
    new Promise((resolve, reject) => {
      const server = appInstance!.app.listen(port, '127.0.0.1', () => {
        httpServer = server;
        const addr = server.address();
        const actual = typeof addr === 'object' && addr ? addr.port : port;
        resolve(actual);
      });
      server.once('error', reject);
    });

  try {
    return await listenOnPort(preferredPort);
  } catch {
    return await listenOnPort(0);
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(async () => {
    hydrateShellPath();
    installMacAppMenu();
    boundPort = await startBackendServer();
    const settings = appInstance?.getSettings();
    if (settings) {
      applyLoginItem(Boolean(settings.launchAtLogin));
    }
    createSystemTray();
    createMainWindow();

    app.on('activate', () => {
      showMainWindow();
    });
  });

  app.on('before-quit', async (event) => {
    if (!appInstance) return;
    isQuitting = true;
    event.preventDefault();
    const instance = appInstance;
    appInstance = null;
    try {
      httpServer?.close();
      await instance.close();
    } finally {
      tray?.destroy();
      tray = null;
      app.exit(0);
    }
  });
}
