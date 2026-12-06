import { useEffect, useState } from 'react';
import { Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { ProjectState, ServiceDefinition } from '../../../shared/types';

interface ServiceEditorModalProps {
  open: boolean;
  project: ProjectState | null;
  onClose: () => void;
  onSave: (projectId: string, services: Array<Partial<ServiceDefinition>>) => Promise<void>;
  onReset: (projectId: string) => Promise<void>;
}

interface DraftService {
  key: string;
  id?: string;
  name: string;
  framework: string;
  command: string;
  cwd: string;
  expectedPort: string;
}

export function ServiceEditorModal({
  open,
  project,
  onClose,
  onSave,
  onReset,
}: ServiceEditorModalProps) {
  const [drafts, setDrafts] = useState<DraftService[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open && project) {
      setDrafts(
        project.services.map((s, idx) => ({
          key: `${s.id}-${idx}`,
          id: s.id,
          name: s.name,
          framework: s.framework ?? '',
          command: s.command,
          cwd: s.cwd === project.path ? '' : s.cwd,
          expectedPort: s.expectedPort ? String(s.expectedPort) : '',
        }))
      );
      setErrorMsg(null);
    }
  }, [open, project]);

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

  if (!open || !project) return null;

  const updateRow = (index: number, patch: Partial<DraftService>) => {
    setDrafts((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const addRow = () => {
    setDrafts((prev) => [
      ...prev,
      {
        key: `new-${Date.now()}-${prev.length}`,
        name: '',
        framework: '',
        command: '',
        cwd: '',
        expectedPort: '',
      },
    ]);
  };

  const removeRow = (index: number) => {
    setDrafts((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSave = async () => {
    const valid = drafts.filter((d) => d.name.trim() && d.command.trim());
    if (valid.length === 0) {
      setErrorMsg('Add at least one service with a name and command.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const payload: Array<Partial<ServiceDefinition>> = valid.map((d) => {
        const portNum = d.expectedPort.trim() ? Number(d.expectedPort.trim()) : undefined;
        return {
          id: d.id,
          name: d.name.trim(),
          framework: d.framework.trim() || undefined,
          command: d.command.trim(),
          cwd: d.cwd.trim() || project.path,
          expectedPort:
            portNum && Number.isInteger(portNum) && portNum >= 80 && portNum <= 65535
              ? portNum
              : undefined,
        };
      });
      await onSave(project.id, payload);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save services');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await onReset(project.id);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset services');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border overflow-hidden"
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
              Edit Services — {project.name}
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Saved locally by Dev Launcher without modifying your project repository.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close service editor"
            className="p-1.5 rounded-lg cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-3.5 overflow-y-auto">
          {drafts.map((row, idx) => (
            <div
              key={row.key}
              className="p-3.5 rounded-xl border space-y-2.5"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  value={row.name}
                  onChange={(e) => updateRow(idx, { name: e.target.value })}
                  placeholder="Service name (e.g. web)"
                  className="sm:col-span-4 h-8 px-2.5 rounded-md border text-xs font-medium outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                <input
                  type="text"
                  value={row.framework}
                  onChange={(e) => updateRow(idx, { framework: e.target.value })}
                  placeholder="Framework (e.g. Vite)"
                  className="sm:col-span-4 h-8 px-2.5 rounded-md border text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={row.expectedPort}
                  onChange={(e) => updateRow(idx, { expectedPort: e.target.value })}
                  placeholder="Port (opt)"
                  className="sm:col-span-3 h-8 px-2.5 rounded-md border text-xs font-mono outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                <div className="sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    disabled={drafts.length <= 1}
                    onClick={() => removeRow(idx)}
                    title="Remove service"
                    className="p-1.5 rounded-md cursor-pointer disabled:opacity-30"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={row.command}
                  onChange={(e) => updateRow(idx, { command: e.target.value })}
                  placeholder="Command (e.g. npm run dev)"
                  className="sm:col-span-8 h-8 px-2.5 rounded-md border text-xs font-mono outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                <input
                  type="text"
                  value={row.cwd}
                  onChange={(e) => updateRow(idx, { cwd: e.target.value })}
                  placeholder="Subfolder (blank = root)"
                  className="sm:col-span-4 h-8 px-2.5 rounded-md border text-xs font-mono outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>
          ))}

          <button
            type="button"
            onClick={addRow}
            className="w-full h-9 rounded-lg border border-dashed text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            style={{
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Service</span>
          </button>

          {errorMsg && (
            <div className="text-xs font-medium" style={{ color: 'var(--accent-red)' }}>
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-5 py-3.5 border-t flex items-center justify-between gap-2 shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            {project.hasCustomOverrides && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleReset()}
                className="h-9 px-3 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'transparent',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset to Auto-Detected</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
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
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="h-9 px-4 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--accent-emerald)',
                color: '#ffffff',
              }}
            >
              {saving ? 'Saving…' : 'Save Services'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
