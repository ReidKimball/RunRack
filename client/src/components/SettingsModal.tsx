import { useEffect, useState } from 'react';
import { FolderPlus, RefreshCw, Trash2, X } from 'lucide-react';
import type { IdeOption, IdePresetId, LauncherSettings } from '../../../shared/types';
import { IdeIcon } from './IdeIcon';

interface SettingsModalProps {
  open: boolean;
  settings: LauncherSettings | null;
  availableIdes: IdeOption[];
  projectCount: number;
  onClose: () => void;
  onSaveSettings: (next: LauncherSettings) => Promise<void>;
  onRescan: () => Promise<void>;
}

export function SettingsModal({
  open,
  settings,
  availableIdes,
  projectCount,
  onClose,
  onSaveSettings,
  onRescan,
}: SettingsModalProps) {
  const [folders, setFolders] = useState<string[]>([]);
  const [newFolder, setNewFolder] = useState('');
  const [idePreset, setIdePreset] = useState<IdePresetId>('vscode');
  const [customIdeName, setCustomIdeName] = useState('');
  const [customIdeCommand, setCustomIdeCommand] = useState('');
  const [saving, setSaving] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open && settings) {
      setFolders(settings.rootFolders);
      setIdePreset(settings.idePreset ?? 'vscode');
      setCustomIdeName(settings.customIdeName ?? '');
      setCustomIdeCommand(settings.customIdeCommand ?? '');
      setNewFolder('');
      setStatusMsg(null);
    }
  }, [open, settings]);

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

  const selectedIdeMeta = availableIdes.find((i) => i.id === idePreset);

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
        {/* Header */}
        <div
          className="px-5 py-4 border-b flex items-center justify-between shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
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

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Default IDE Selector */}
          <div className="space-y-2.5">
            <label
              htmlFor="default-ide-select"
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
                  placeholder="Executable path or CLI (e.g. C:\...\zed.exe)"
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
                placeholder="C:\Users\Reid\Documents\OtherProjects"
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
        </div>
      </div>
    </div>
  );
}
