import { useEffect } from 'react';
import { AlertTriangle, Play, Square, X } from 'lucide-react';
import type { PreflightCheckResult } from '../../../shared/types';

interface PortConflictModalProps {
  conflict: PreflightCheckResult | null;
  busy: boolean;
  onStopConflictingAndStart: () => void;
  onKeepAndStart: () => void;
  onCancel: () => void;
}

export function PortConflictModal({
  conflict,
  busy,
  onStopConflictingAndStart,
  onKeepAndStart,
  onCancel,
}: PortConflictModalProps) {
  useEffect(() => {
    if (!conflict) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [conflict, busy, onCancel]);

  if (!conflict) return null;

  const targetLabel = conflict.serviceName
    ? `${conflict.projectName} · ${conflict.serviceName}`
    : conflict.projectName;

  const managedProjects = Array.from(
    new Map(
      conflict.conflicts
        .filter((c) => c.holder.kind === 'managed')
        .map((c) => {
          const h = c.holder as Extract<typeof c.holder, { kind: 'managed' }>;
          return [h.projectId, h.projectName] as const;
        })
    ).values()
  );

  const externalHolders = conflict.conflicts.filter((c) => c.holder.kind === 'external');
  const canStopOrKill =
    managedProjects.length > 0 ||
    externalHolders.some((c) => c.holder.kind === 'external' && c.holder.pid > 0);

  let stopLabel = 'Stop Conflicting & Start';
  let keepLabel = 'Keep Running & Start';

  if (managedProjects.length === 1 && externalHolders.length === 0) {
    stopLabel = `Stop ${managedProjects[0]} & Start`;
    keepLabel = `Keep ${managedProjects[0]} & Start`;
  } else if (managedProjects.length > 1 && externalHolders.length === 0) {
    stopLabel = `Stop ${managedProjects.length} Projects & Start`;
    keepLabel = 'Keep Running & Start';
  } else if (managedProjects.length === 0 && externalHolders.length === 1) {
    const ext = externalHolders[0].holder as Extract<
      (typeof externalHolders)[0]['holder'],
      { kind: 'external' }
    >;
    stopLabel = `Kill ${ext.processName} & Start`;
    keepLabel = 'Keep Running & Start';
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)', backdropFilter: 'blur(4px)' }}
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="port-conflict-title"
        className="w-full max-w-md rounded-xl border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-5 py-4 border-b flex items-start justify-between gap-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <span
              className="mt-0.5 w-7 h-7 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'rgba(245, 158, 11, 0.12)',
                borderColor: 'rgba(245, 158, 11, 0.35)',
                color: 'var(--accent-amber)',
              }}
            >
              <AlertTriangle className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="port-conflict-title"
                className="text-sm font-semibold leading-snug"
                style={{ color: 'var(--text-primary)' }}
              >
                Port conflict starting {targetLabel}
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Running on a shifted port can break CORS, auth callbacks, or API requests.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close port conflict prompt"
            className="p-1 rounded-lg cursor-pointer disabled:opacity-40"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Conflict list */}
        <div className="p-5 space-y-2.5">
          {conflict.conflicts.map((item) => (
            <div
              key={`${item.targetServiceId}:${item.port}`}
              className="px-3 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="min-w-0">
                <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                  {item.targetServiceName}
                </span>{' '}
                <span style={{ color: 'var(--text-muted)' }}>expects</span>{' '}
                <span className="font-mono font-semibold" style={{ color: 'var(--accent-amber)' }}>
                  :{item.port}
                </span>
              </div>
              <div className="text-right shrink-0 truncate max-w-[55%]" style={{ color: 'var(--text-secondary)' }}>
                {item.holder.kind === 'managed' ? (
                  <span>
                    used by <strong style={{ color: 'var(--text-primary)' }}>{item.holder.projectName}</strong>{' '}
                    <span className="font-mono" style={{ color: 'var(--text-muted)' }}>
                      ({item.holder.serviceName})
                    </span>
                  </span>
                ) : (
                  <span className="font-mono">
                    {item.holder.processName}
                    {item.holder.pid > 0 ? ` (PID ${item.holder.pid})` : ''}
                  </span>
                )}
              </div>
            </div>
          ))}

          {/* Action buttons */}
          <div className="pt-2 flex flex-col gap-2">
            {canStopOrKill && (
              <button
                type="button"
                disabled={busy}
                onClick={onStopConflictingAndStart}
                className="w-full h-9 px-3.5 rounded-lg text-xs font-medium border inline-flex items-center justify-center gap-2 transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--accent-emerald-soft)',
                  borderColor: 'var(--accent-emerald-border)',
                  color: 'var(--accent-emerald)',
                }}
              >
                <Square className="w-3 h-3 fill-current" />
                <span>{busy ? 'Resolving…' : stopLabel}</span>
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={onKeepAndStart}
              className="w-full h-9 px-3.5 rounded-lg text-xs font-medium border inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 hover:bg-[var(--bg-surface-hover)]"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Play className="w-3 h-3 fill-current" />
              <span>{keepLabel}</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="w-full h-8 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 hover:bg-[var(--bg-surface-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
