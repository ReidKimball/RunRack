import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Trash2 } from 'lucide-react';
import type { LogEntry, ServiceState } from '../../../shared/types';

interface LogConsoleProps {
  services: ServiceState[];
  activeTab: string; // 'all' | serviceId
  logs: LogEntry[];
  onSelectTab: (tab: string) => void;
  onClear: () => void;
}

function renderMessageColor(level: LogEntry['level']): string {
  switch (level) {
    case 'error':
      return '#f87171';
    case 'warn':
      return '#fbbf24';
    case 'success':
      return '#34d399';
    case 'info':
      return '#60a5fa';
    default:
      return '#cbd5e1';
  }
}

function renderBadge(entry: LogEntry): { label: string; color: string } {
  const statusMatch = entry.message.match(/\b([2345]\d{2})\b/);
  if (statusMatch) {
    const code = Number(statusMatch[1]);
    if (code >= 500) return { label: String(code), color: '#f87171' };
    if (code >= 400) return { label: String(code), color: '#fbbf24' };
    return { label: String(code), color: '#34d399' };
  }
  if (entry.level === 'error') return { label: 'ERR ', color: '#f87171' };
  if (entry.level === 'warn') return { label: 'WARN', color: '#fbbf24' };
  if (entry.level === 'success') return { label: 'OK  ', color: '#34d399' };
  return { label: 'INFO', color: '#60a5fa' };
}

export function LogConsole({
  services,
  activeTab,
  logs,
  onSelectTab,
  onClear,
}: LogConsoleProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const visibleLogs =
    activeTab === 'all' ? logs : logs.filter((entry) => entry.serviceId === activeTab);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || collapsed) return;
    el.scrollTop = el.scrollHeight;
  }, [visibleLogs.length, collapsed, activeTab]);

  const handleCopy = async () => {
    const text = visibleLogs
      .map((l) => `${l.timestamp} [${l.serviceName}] ${l.message}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <section
      className="rounded-xl border overflow-hidden flex flex-col"
      style={{
        backgroundColor: 'var(--bg-terminal)',
        borderColor: 'var(--border-subtle)',
        boxShadow: 'var(--shadow-card)',
        flex: collapsed ? '0 0 auto' : '1 1 260px',
        minHeight: collapsed ? undefined : '220px',
      }}
    >
      {/* Header Bar */}
      <div
        className="h-11 px-3.5 flex items-center justify-between border-b select-none shrink-0"
        style={{
          backgroundColor: 'var(--bg-terminal-header)',
          borderColor: '#1f2633',
        }}
      >
        <div className="flex items-center gap-1 overflow-x-auto h-full">
          <button
            type="button"
            onClick={() => onSelectTab('all')}
            className="h-full px-2.5 text-xs font-medium relative transition-colors cursor-pointer"
            style={{ color: activeTab === 'all' ? '#f1f5f9' : '#8b95a7' }}
          >
            All
            {activeTab === 'all' && (
              <span
                className="absolute bottom-0 left-1 right-1 h-[2px] rounded-full"
                style={{ backgroundColor: '#38bdf8' }}
              />
            )}
          </button>

          {services.map((svc) => {
            const selected = activeTab === svc.id;
            return (
              <button
                key={svc.id}
                type="button"
                onClick={() => onSelectTab(svc.id)}
                className="h-full px-2.5 text-xs font-medium relative transition-colors cursor-pointer whitespace-nowrap"
                style={{ color: selected ? '#f1f5f9' : '#8b95a7' }}
              >
                {svc.name}
                {selected && (
                  <span
                    className="absolute bottom-0 left-1 right-1 h-[2px] rounded-full"
                    style={{ backgroundColor: '#38bdf8' }}
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 shrink-0 text-xs" style={{ color: '#94a3b8' }}>
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
            title="Clear logs"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
            title="Copy visible logs"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-400">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1 rounded hover:text-white transition-colors cursor-pointer"
            title={collapsed ? 'Expand console' : 'Collapse console'}
            aria-label={collapsed ? 'Expand console' : 'Collapse console'}
          >
            {collapsed ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronUp className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Log Body */}
      {!collapsed && (
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto p-4 font-mono text-[12.5px] leading-relaxed space-y-1"
        >
          {visibleLogs.length === 0 ? (
            <div className="text-slate-500 py-4 text-xs">
              Waiting for output… Start a server above to stream live logs here.
            </div>
          ) : (
            visibleLogs.map((entry) => {
              const badge = renderBadge(entry);
              return (
                <div key={entry.id} className="flex items-start gap-3">
                  <span className="text-slate-500 shrink-0 select-none">{entry.timestamp}</span>
                  <span
                    className="shrink-0 font-semibold w-10 select-none"
                    style={{ color: badge.color }}
                  >
                    {badge.label}
                  </span>
                  {activeTab === 'all' && services.length > 1 && (
                    <span className="text-slate-400 shrink-0">[{entry.serviceName}]</span>
                  )}
                  <span
                    className="min-w-0 break-words whitespace-pre-wrap"
                    style={{ color: renderMessageColor(entry.level) }}
                  >
                    {entry.message}
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
}
