import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowUpRight, Package, RotateCw } from 'lucide-react';
import type { ServiceState } from '../../../shared/types';

interface ServerCardProps {
  service: ServiceState;
  busy: boolean;
  onToggle: (service: ServiceState) => void;
  onRestart: (service: ServiceState) => void;
  onKillConflictAndRetry: (service: ServiceState) => void;
  onReclaimPort: (service: ServiceState) => void;
  onInstallAndRetry: (service: ServiceState) => void;
}

function formatUptime(totalSeconds?: number): string {
  if (typeof totalSeconds !== 'number' || totalSeconds < 0) return '0s';
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const mins = Math.floor(totalSeconds / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}

export function ServerCard({
  service,
  busy,
  onToggle,
  onRestart,
  onKillConflictAndRetry,
  onReclaimPort,
  onInstallAndRetry,
}: ServerCardProps) {
  const isInstalling = Boolean(service.installingDependencies);
  const isRunning = service.status === 'running';
  const isStarting = service.status === 'starting';
  const isStopping = service.status === 'stopping';
  const isActive = isRunning || isStarting;
  const isError = service.status === 'error';
  const hasPortDrift = Boolean(isActive && service.portDrift);

  // Tick uptime smoothly client-side while active
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isActive || !service.startedAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [isActive, service.startedAt]);

  const liveUptime =
    isActive && service.startedAt
      ? Math.max(0, Math.floor((now - service.startedAt) / 1000))
      : service.uptimeSeconds;

  const dotColor = isRunning
    ? hasPortDrift
      ? 'var(--accent-amber)'
      : 'var(--accent-emerald)'
    : isStarting
      ? 'var(--accent-amber)'
      : isError
        ? 'var(--accent-red)'
        : 'var(--border-strong)';

  const displayHost = service.detectedUrl
    ? service.detectedUrl.replace(/^https?:\/\//, '')
    : service.expectedPort
      ? `localhost:${service.expectedPort}`
      : null;

  return (
    <div
      className="rounded-xl border overflow-hidden transition-all"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        boxShadow: 'var(--shadow-card)',
        borderTopWidth: isActive ? '2.5px' : '1px',
        borderTopColor: isActive
          ? hasPortDrift
            ? 'var(--accent-amber)'
            : 'var(--accent-emerald)'
          : 'var(--border-subtle)',
      }}
    >
      <div className="p-4 flex flex-col gap-3.5">
        {/* Top Row: Name + Framework | Toggle Switch + Single Clockwise Restart */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${isStarting ? 'animate-pulse-dot' : ''}`}
              style={{ backgroundColor: dotColor }}
            />
            <span
              className="text-[15px] font-semibold truncate"
              style={{ color: 'var(--text-primary)' }}
            >
              {service.name}
            </span>
            {service.framework && (
              <span className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                ({service.framework})
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Tactile ON/OFF pill switch */}
            <button
              type="button"
              role="switch"
              aria-checked={isActive}
              aria-label={`${isActive ? 'Stop' : 'Start'} ${service.name}`}
              title={`${isActive ? 'Stop' : 'Start'} ${service.name}`}
              disabled={busy || isStopping}
              onClick={() => onToggle(service)}
              className="relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: isActive ? 'var(--accent-emerald)' : 'var(--toggle-off)',
              }}
            >
              <span
                className="inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform"
                style={{
                  transform: isActive ? 'translateX(22px)' : 'translateX(3px)',
                }}
              />
            </button>

            {/* Unambiguous Single Clockwise Restart Arrow */}
            <button
              type="button"
              disabled={busy || !isActive}
              onClick={() => onRestart(service)}
              title={`Restart ${service.name}`}
              aria-label={`Restart ${service.name}`}
              className="h-7 w-7 rounded-md border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              <RotateCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Bottom Row: Clickable Localhost Chip | Uptime & Memory Telemetry */}
        <div className="flex items-center justify-between gap-2 min-h-[28px]">
          {service.detectedUrl && isActive ? (
            <a
              href={service.detectedUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono font-medium border transition-opacity hover:opacity-85"
              style={{
                backgroundColor: 'var(--accent-cyan-soft)',
                borderColor: 'var(--accent-cyan-border)',
                color: 'var(--accent-cyan)',
              }}
            >
              <span>{displayHost}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          ) : (
            <span
              className="inline-flex items-center px-2 py-1 rounded-md text-xs font-mono border"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              {isInstalling
                ? 'Installing dependencies…'
                : isStarting
                  ? 'Starting…'
                  : isActive
                    ? 'Active (no port)'
                    : displayHost
                      ? `${displayHost} · idle`
                      : service.command}
            </span>
          )}

          <div className="text-xs font-mono shrink-0" style={{ color: 'var(--text-muted)' }}>
            {isInstalling ? (
              <span style={{ color: 'var(--accent-amber)' }}>Installing</span>
            ) : isActive ? (
              <span>
                {formatUptime(liveUptime)}
                {typeof service.memoryMb === 'number' && service.memoryMb > 0
                  ? ` · ${service.memoryMb} MB`
                  : ''}
              </span>
            ) : isError ? (
              <span style={{ color: 'var(--accent-red)' }}>Exited</span>
            ) : (
              <span>Stopped</span>
            )}
          </div>
        </div>

        {hasPortDrift && service.portDrift && (() => {
          const drift = service.portDrift;
          const holderDesc = drift.holderProjectName
            ? `:${drift.expectedPort} used by ${drift.holderProjectName}`
            : drift.holderProcessName
              ? `:${drift.expectedPort} used by ${drift.holderProcessName}${drift.holderPid ? ` (${drift.holderPid})` : ''}`
              : `:${drift.expectedPort} is now free`;
          const summary = `Port shifted :${drift.expectedPort} → :${drift.actualPort} (${holderDesc})`;
          const actionLabel = drift.holderProjectName
            ? `Reclaim :${drift.expectedPort}`
            : drift.holderPid
              ? `Kill & Reclaim :${drift.expectedPort}`
              : `Restart on :${drift.expectedPort}`;
          const actionTooltip = drift.holderProjectName
            ? `Stop ${drift.holderProjectName} and restart ${service.name} on :${drift.expectedPort}`
            : drift.holderPid
              ? `Kill ${drift.holderProcessName ?? 'process'} (PID ${drift.holderPid}) and restart ${service.name} on :${drift.expectedPort}`
              : `Restart ${service.name} on :${drift.expectedPort}`;
          return (
            <div
              className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs"
              style={{
                backgroundColor: 'rgba(245, 158, 11, 0.1)',
                borderColor: 'rgba(245, 158, 11, 0.35)',
                color: 'var(--accent-amber)',
              }}
            >
              <span className="flex items-center gap-1.5 min-w-0 truncate" title={summary}>
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate font-mono">{summary}</span>
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => onReclaimPort(service)}
                title={actionTooltip}
                className="px-2 py-0.5 rounded font-medium shrink-0 border cursor-pointer disabled:opacity-50 transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'rgba(245, 158, 11, 0.18)',
                  borderColor: 'rgba(245, 158, 11, 0.45)',
                  color: 'var(--accent-amber)',
                }}
              >
                {actionLabel}
              </button>
            </div>
          );
        })()}

        {service.portConflict && !isActive && (
          <div
            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs"
            style={{
              backgroundColor: 'rgba(245, 158, 11, 0.1)',
              borderColor: 'rgba(245, 158, 11, 0.35)',
              color: 'var(--accent-amber)',
            }}
          >
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate font-mono">
                Port :{service.portConflict.port} in use
                {service.portConflict.projectName
                  ? ` by ${service.portConflict.projectName}`
                  : service.portConflict.processName
                    ? ` by ${service.portConflict.processName}`
                    : ''}
                {!service.portConflict.projectName && service.portConflict.pid
                  ? ` (${service.portConflict.pid})`
                  : ''}
              </span>
            </span>
            {service.portConflict.pid && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onKillConflictAndRetry(service)}
                className="px-2 py-0.5 rounded font-medium shrink-0 border cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'rgba(245, 158, 11, 0.18)',
                  borderColor: 'rgba(245, 158, 11, 0.45)',
                  color: 'var(--accent-amber)',
                }}
              >
                Kill &amp; Retry
              </button>
            )}
          </div>
        )}

        {service.missingDependency && !isInstalling && !service.portConflict && (
          <div
            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs"
            style={{
              backgroundColor: 'rgba(245, 158, 11, 0.1)',
              borderColor: 'rgba(245, 158, 11, 0.35)',
              color: 'var(--accent-amber)',
            }}
          >
            <span
              className="flex items-center gap-1.5 min-w-0 truncate"
              title={service.missingDependency.reason}
            >
              <Package className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{service.missingDependency.reason}</span>
            </span>
            {service.missingDependency.installCommand && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onInstallAndRetry(service)}
                title={`Runs "${service.missingDependency.installCommand}" and restarts ${service.name}`}
                className="px-2 py-0.5 rounded font-medium shrink-0 border cursor-pointer disabled:opacity-50 transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'rgba(245, 158, 11, 0.18)',
                  borderColor: 'rgba(245, 158, 11, 0.45)',
                  color: 'var(--accent-amber)',
                }}
              >
                Install &amp; Retry
              </button>
            )}
          </div>
        )}

        {isError && service.lastError && !service.portConflict && !service.missingDependency && (
          <div
            className="text-xs font-mono px-2.5 py-1.5 rounded-md truncate border"
            style={{
              backgroundColor: 'var(--accent-red-soft)',
              borderColor: 'var(--accent-red-border)',
              color: 'var(--accent-red)',
            }}
            title={service.lastError}
          >
            {service.lastError}
          </div>
        )}
      </div>
    </div>
  );
}
