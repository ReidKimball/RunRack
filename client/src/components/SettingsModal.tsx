import { useCallback, useEffect, useState } from 'react';
import { FolderPlus, Radio, RefreshCw, Skull, Trash2, X } from 'lucide-react';
import type {
  IdeOption,
  IdePresetId,
  LauncherSettings,
  ListeningPort,
  PortConflictPolicy,
} from '../../../shared/types';

const PORT_CONFLICT_OPTIONS: Array<{
  value: PortConflictPolicy;
  label: string;
  description: string;
}> = [
  {
    value: 'ask',
    label: 'Ask me',
    description: 'Prompt before starting a project or service that shares a port.',
  },
  {
    value: 'auto-stop',
    label: 'Auto-stop conflicting',
    description:
      'Automatically stop conflicting RunRack projects so the new one gets its native ports. Still prompts before killing external processes.',
  },
  {
    value: 'allow-shift',
    label: 'Allow port shift',
    description:
      'Start immediately and let servers pick another port. Drifted cards still show an amber warning.',
  },
];
import { api } from '../api';
import { IdeIcon } from './IdeIcon';

export type SettingsTab = 'general' | 'ports';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  settings: LauncherSettings | null;
  availableIdes: IdeOption[];
  projectCount: number;
  onClose: () => void;
  onSaveSettings: (next: LauncherSettings) => Promise<void>;
  onRescan: () => Promise<void>;
}

export function SettingsModal({
  open,
  initialTab = 'general',
  settings,
  availableIdes,
  projectCount,
  onClose,
  onSaveSettings,
  onRescan,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [folders, setFolders] = useState<string[]>([]);
  const [newFolder, setNewFolder] = useState('');
  const [idePreset, setIdePreset] = useState<IdePresetId>('vscode');
  const [customIdeName, setCustomIdeName] = useState('');
  const [customIdeCommand, setCustomIdeCommand] = useState('');
  const [launchAtLogin, setLaunchAtLogin] = useState(false);
  const [portConflictPolicy, setPortConflictPolicy] = useState<PortConflictPolicy>('ask');
  const [saving, setSaving] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Active Ports tab state
  const [ports, setPorts] = useState<ListeningPort[]>([]);
  const [loadingPorts, setLoadingPorts] = useState(false);
  const [killingPid, setKillingPid] = useState<number | null>(null);
  const [portError, setPortError] = useState<string | null>(null);

  const loadPorts = useCallback(async () => {
    setLoadingPorts(true);
    setPortError(null);
    try {
      const res = await api.getPorts();
      setPorts(res.ports);
    } catch (err) {
      setPortError(err instanceof Error ? err.message : 'Failed to scan ports');
    } finally {
      setLoadingPorts(false);
    }
  }, []);

  useEffect(() => {
    if (open && settings) {
      setTab(initialTab);
      setFolders(settings.rootFolders);
      setIdePreset(settings.idePreset ?? 'vscode');
      setCustomIdeName(settings.customIdeName ?? '');
      setCustomIdeCommand(settings.customIdeCommand ?? '');
      setLaunchAtLogin(Boolean(settings.launchAtLogin));
      setPortConflictPolicy(settings.portConflictPolicy ?? 'ask');
      setNewFolder('');
      setStatusMsg(null);
    }
  }, [open, settings, initialTab]);

  useEffect(() => {
    if (open && tab === 'ports') {
      void loadPorts();
    }
  }, [open, tab, loadPorts]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !settings) return null;

  const customCommandInvalid = idePreset === 'custom' && customIdeCommand.trim().length === 0;

  const handleAddFolder = () => {
    const trimmed = newFolder.trim();
    if (!trimmed) return;
    if (!folders.includes(trimmed)) {
      setFolders((prev) => [...prev, trimmed]);
    }
    setNewFolder('');
  };

  const handleRemoveFolder = (target: string) => {
    setFolders((prev) => prev.filter((f) => f !== target));
  };

  const handleSave = async () => {
    if (folders.length === 0 || customCommandInvalid) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      await onSaveSettings({
        ...settings,
        rootFolders: folders,
        idePreset,
        customIdeName: customIdeName.trim(),
        customIdeCommand: customIdeCommand.trim(),
        launchAtLogin,
        portConflictPolicy,
      });
      setStatusMsg('Settings saved.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleRescan = async () => {
    setRescanning(true);
    setStatusMsg(null);
    try {
      await onRescan();
      setStatusMsg('Rescan complete.');
    } finally {
      setRescanning(false);
    }
  };

  const handleKillPort = async (pid: number) => {
    setKillingPid(pid);
    setPortError(null);
    try {
      await api.killPort(pid);
      await loadPorts();
    } catch (err) {
      setPortError(err instanceof Error ? err.message : 'Failed to kill process');
    } finally {
      setKillingPid(null);
    }
  };

  const selectedIdeMeta = availableIdes.find((i) => i.id === idePreset);
  const isMac =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header + Subtle Tabs */}
        <div
          className="px-5 pt-4 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                Settings
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Auto-watching {folders.length} root folder{folders.length === 1 ? '' : 's'} ·{' '}
                {projectCount} projects discovered
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="p-1.5 rounded-lg cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setTab('general')}
              className="pb-2.5 text-xs font-medium relative cursor-pointer transition-colors"
              style={{ color: tab === 'general' ? 'var(--text-primary)' : 'var(--text-muted)' }}
            >
              General
              {tab === 'general' && (
                <span
                  className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full"
                  style={{ backgroundColor: 'var(--accent-cyan)' }}
                />
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab('ports')}
              className="pb-2.5 text-xs font-medium relative cursor-pointer transition-colors inline-flex items-center gap-1.5"
              style={{ color: tab === 'ports' ? 'var(--text-primary)' : 'var(--text-muted)' }}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Active Ports</span>
              {tab === 'ports' && (
                <span
                  className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full"
                  style={{ backgroundColor: 'var(--accent-cyan)' }}
                />
              )}
            </button>
          </div>
        </div>

        {/* Body */}
        {tab === 'general' ? (
          <div className="p-5 space-y-5 overflow-y-auto">
            {/* Default IDE Selector */}
            <div className="space-y-2.5">
              <label
                className="block text-xs font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                Default IDE
              </label>

              <div className="grid grid-cols-2 gap-2">
                {availableIdes.map((ide) => {
                  const selected = ide.id === idePreset;
                  return (
                    <button
                      key={ide.id}
                      type="button"
                      onClick={() => setIdePreset(ide.id)}
                      className="px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between gap-1.5"
                      style={{
                        backgroundColor: selected ? 'var(--accent-cyan-soft)' : 'var(--bg-input)',
                        borderColor: selected ? 'var(--accent-cyan-border)' : 'var(--border-subtle)',
                        color: selected ? 'var(--accent-cyan)' : 'var(--text-primary)',
                      }}
                      title={ide.resolvedPath ?? ide.label}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <IdeIcon iconUrl={ide.iconUrl} size={16} />
                        <span className="text-xs font-medium truncate">{ide.label}</span>
                      </span>
                      {ide.id !== 'custom' && ide.installed && (
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: 'var(--accent-emerald)' }}
                          title="Detected on this machine"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {idePreset !== 'custom' && selectedIdeMeta?.resolvedPath && (
                <p
                  className="text-[11px] font-mono truncate"
                  style={{ color: 'var(--text-muted)' }}
                  title={selectedIdeMeta.resolvedPath}
                >
                  Detected: {selectedIdeMeta.resolvedPath}
                </p>
              )}

              {idePreset === 'custom' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <input
                    type="text"
                    value={customIdeName}
                    onChange={(e) => setCustomIdeName(e.target.value)}
                    placeholder="Button label (e.g. Zed)"
                    className="h-9 px-3 rounded-lg border text-xs outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <input
                    type="text"
                    value={customIdeCommand}
                    onChange={(e) => setCustomIdeCommand(e.target.value)}
                    placeholder={
                    isMac ? '/Applications/Zed.app or zed' : 'Executable path or CLI (e.g. C:\\...\\zed.exe)'
                  }
                    className="sm:col-span-2 h-9 px-3 rounded-lg border text-xs font-mono outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              )}
            </div>

            {/* Launch at Login */}
            <div
              className="p-3.5 rounded-lg border flex items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="text-xs">
                <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                  Launch at Login
                </div>
                <div className="mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Start RunRack silently in the system tray when you sign in.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={launchAtLogin}
                aria-label="Launch at Login"
                onClick={() => setLaunchAtLogin((v) => !v)}
                className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer"
                style={{
                  backgroundColor: launchAtLogin ? 'var(--accent-emerald)' : 'var(--toggle-off)',
                }}
              >
                <span
                  className="inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform"
                  style={{
                    transform: launchAtLogin ? 'translateX(22px)' : 'translateX(3px)',
                  }}
                />
              </button>
            </div>

            {/* Port Conflicts Policy */}
            <div className="space-y-2.5">
              <label
                className="block text-xs font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                Port Conflicts
              </label>

              <div className="space-y-1.5" role="radiogroup" aria-label="Port Conflicts">
                {PORT_CONFLICT_OPTIONS.map((opt) => {
                  const selected = portConflictPolicy === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setPortConflictPolicy(opt.value)}
                      className="w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer flex items-start gap-2.5"
                      style={{
                        backgroundColor: selected ? 'var(--accent-cyan-soft)' : 'var(--bg-input)',
                        borderColor: selected ? 'var(--accent-cyan-border)' : 'var(--border-subtle)',
                      }}
                    >
                      <span
                        className="mt-0.5 w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0"
                        style={{
                          borderColor: selected ? 'var(--accent-cyan)' : 'var(--border-strong)',
                        }}
                      >
                        {selected && (
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: 'var(--accent-cyan)' }}
                          />
                        )}
                      </span>
                      <div className="text-xs min-w-0">
                        <div
                          className="font-medium"
                          style={{ color: selected ? 'var(--accent-cyan)' : 'var(--text-primary)' }}
                        >
                          {opt.label}
                        </div>
                        <div className="mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          {opt.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Root Folders */}
            <div className="space-y-2.5">
              <label
                className="block text-xs font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                Project Root Folders
              </label>

              <div className="space-y-1.5">
                {folders.map((folder) => (
                  <div
                    key={folder}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs font-mono"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <span className="truncate" title={folder}>
                      {folder}
                    </span>
                    <button
                      type="button"
                      disabled={folders.length <= 1}
                      onClick={() => handleRemoveFolder(folder)}
                      title="Remove folder"
                      className="p-1 rounded cursor-pointer disabled:opacity-30"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newFolder}
                  onChange={(e) => setNewFolder(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddFolder();
                    }
                  }}
                  placeholder={isMac ? '/Users/you/Projects' : 'C:\\Users\\Reid\\Documents\\OtherProjects'}
                  className="flex-1 h-9 px-3 rounded-lg border text-xs font-mono outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  onClick={handleAddFolder}
                  className="h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface-hover)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </div>

            {/* Discovery / Manual Rescan */}
            <div
              className="p-3.5 rounded-lg border flex items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="text-xs">
                <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                  Auto-Discovery Watcher Active
                </div>
                <div className="mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  New repos appear automatically, or trigger a full scan anytime.
                </div>
              </div>
              <button
                type="button"
                disabled={rescanning}
                onClick={() => void handleRescan()}
                className="h-8 px-3 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rescanning ? 'animate-spin' : ''}`} />
                <span>Rescan</span>
              </button>
            </div>

            {statusMsg && (
              <div className="text-xs font-medium" style={{ color: 'var(--accent-emerald)' }}>
                {statusMsg}
              </div>
            )}
          </div>
        ) : (
          <div className="p-5 space-y-3 overflow-y-auto">
            <div className="flex items-center justify-between">
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Listening TCP ports on this machine (kill rogue processes holding dev ports).
              </p>
              <button
                type="button"
                disabled={loadingPorts}
                onClick={() => void loadPorts()}
                className="h-8 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingPorts ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {portError && (
              <div className="text-xs font-medium" style={{ color: 'var(--accent-red)' }}>
                {portError}
              </div>
            )}

            {loadingPorts && ports.length === 0 ? (
              <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                Scanning listening ports…
              </div>
            ) : ports.length === 0 ? (
              <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                No active dev ports detected.
              </div>
            ) : (
              <div className="space-y-1.5">
                {ports.map((entry) => (
                  <div
                    key={`${entry.port}-${entry.pid}`}
                    className="px-3 py-2.5 rounded-lg border flex items-center justify-between gap-3"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span
                        className="px-2 py-0.5 rounded font-mono text-xs font-semibold border shrink-0"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--accent-cyan)',
                        }}
                      >
                        :{entry.port}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="text-xs font-medium truncate"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {entry.processName}
                          </span>
                          <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                            PID {entry.pid}
                          </span>
                        </div>
                        <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {entry.managedByLauncher
                            ? `Managed · ${entry.projectName}/${entry.serviceName}`
                            : entry.commandLine || 'External process'}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={killingPid === entry.pid}
                      onClick={() => void handleKillPort(entry.pid)}
                      title={`Terminate ${entry.processName} (PID ${entry.pid})`}
                      className="h-7 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--accent-red-soft)',
                        borderColor: 'var(--accent-red-border)',
                        color: 'var(--accent-red)',
                      }}
                    >
                      <Skull className="w-3 h-3" />
                      <span>{killingPid === entry.pid ? 'Killing…' : 'Kill'}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div
          className="px-5 py-3.5 border-t flex items-center justify-end gap-2 shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-lg text-xs font-medium border cursor-pointer"
            style={{
              backgroundColor: 'transparent',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            Close
          </button>
          {tab === 'general' && (
            <button
              type="button"
              disabled={saving || folders.length === 0 || customCommandInvalid}
              onClick={() => void handleSave()}
              className="h-9 px-4 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--accent-emerald)',
                color: '#ffffff',
              }}
            >
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
