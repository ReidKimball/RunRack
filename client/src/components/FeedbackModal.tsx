import { useCallback, useEffect, useRef, useState } from 'react';
import { Bug, Check, Copy, Megaphone, RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { DiagnosticsResponse, FeedbackCategory } from '../../../shared/types';
import {
  buildGitHubBugUrl,
  buildGitHubFeatureUrl,
  buildTallyFeedbackUrl,
  platformToGitHubOsOption,
} from '../../../shared/feedbackLinks';
import { api } from '../api';

export type FeedbackTab = 'feedback' | 'bug';

interface FeedbackModalProps {
  open: boolean;
  initialTab?: FeedbackTab;
  onClose: () => void;
  onNotify?: (message: string, kind?: 'info' | 'error') => void;
}

const FEEDBACK_CATEGORIES: Array<{
  id: FeedbackCategory;
  label: string;
  placeholder: string;
}> = [
  {
    id: 'feature-idea',
    label: 'Feature Idea',
    placeholder:
      'e.g. When switching between microservices, I lose track of which dev server owns which port…',
  },
  {
    id: 'workflow-friction',
    label: 'Workflow Friction',
    placeholder:
      'e.g. Hard to tell which project owns port 3000 without opening Settings first…',
  },
  {
    id: 'general',
    label: 'General Feedback',
    placeholder:
      "Share what's working well, what feels rough, or anything else on your mind…",
  },
];

function detectClientPlatformFallback(): string {
  if (typeof navigator === 'undefined') return 'unknown';
  const raw = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`.toLowerCase();
  if (raw.includes('mac')) return 'darwin';
  if (raw.includes('win')) return 'win32';
  if (raw.includes('linux')) return 'linux';
  return 'unknown';
}

function detectClientArchFallback(): string | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const ua = (navigator.userAgent ?? '').toLowerCase();
  if (ua.includes('arm64') || ua.includes('aarch64')) return 'arm64';
  if (
    ua.includes('x86_64') ||
    ua.includes('win64') ||
    ua.includes('wow64') ||
    ua.includes('x64')
  ) {
    return 'x64';
  }
  return undefined;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to execCommand fallback
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function FeedbackModal({
  open,
  initialTab = 'feedback',
  onClose,
  onNotify,
}: FeedbackModalProps) {
  const [tab, setTab] = useState<FeedbackTab>(initialTab);

  // Share Feedback state
  const [category, setCategory] = useState<FeedbackCategory>('feature-idea');
  const [feedback, setFeedback] = useState('');
  const [wish, setWish] = useState('');

  // Report a Bug state
  const [bugSummary, setBugSummary] = useState('');
  const [bugDetails, setBugDetails] = useState('');
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);

  // Scrubbed local diagnostics state
  const [diagnostics, setDiagnostics] = useState<DiagnosticsResponse | null>(null);
  const [loadingDiagnostics, setLoadingDiagnostics] = useState(false);
  const [diagnosticsError, setDiagnosticsError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const loadDiagnostics = useCallback(async () => {
    setLoadingDiagnostics(true);
    setDiagnosticsError(null);
    try {
      const res = await api.getDiagnostics();
      setDiagnostics(res);
    } catch (err) {
      setDiagnosticsError(
        err instanceof Error ? err.message : 'Failed to load local diagnostics'
      );
    } finally {
      setLoadingDiagnostics(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setCopied(false);
      void loadDiagnostics();
    }
  }, [open, initialTab, loadDiagnostics]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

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

  if (!open) return null;

  const report = diagnostics?.report;
  const appVersion = report?.appVersion || '2.0.0';
  const platform = report?.platform || detectClientPlatformFallback();
  const arch = report?.arch || detectClientArchFallback();
  const osLabel = platformToGitHubOsOption(platform);

  const activeCategoryMeta =
    FEEDBACK_CATEGORIES.find((c) => c.id === category) ?? FEEDBACK_CATEGORIES[0];

  const tallyUrl = buildTallyFeedbackUrl({
    appVersion,
    platform,
    arch,
    category,
    feedback,
    wish,
  });

  const openExternal = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const markCopiedBriefly = () => {
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 2000);
  };

  const handleCopyDiagnostics = async () => {
    if (!diagnostics?.markdown) return;
    const ok = await copyTextToClipboard(diagnostics.markdown);
    if (ok) {
      markCopiedBriefly();
      onNotify?.('Copied scrubbed diagnostics to clipboard', 'info');
    } else {
      onNotify?.('Failed to copy diagnostics to clipboard', 'error');
    }
  };

  const handleOpenGitHubFeature = () => {
    const url = buildGitHubFeatureUrl({
      category,
      friction: feedback,
      idealFlow: wish,
      appVersion,
      platform,
      arch,
    });
    openExternal(url);
  };

  const handleOpenGitHubBug = () => {
    const { url, diagnosticsTruncated } = buildGitHubBugUrl({
      title: bugSummary,
      whatHappened: bugDetails,
      appVersion,
      platform,
      arch,
      includeDiagnostics,
      diagnosticsMarkdown: diagnostics?.markdown,
    });

    openExternal(url);

    if (diagnosticsTruncated && diagnostics?.markdown) {
      void copyTextToClipboard(diagnostics.markdown).then((ok) => {
        if (ok) {
          markCopiedBriefly();
          onNotify?.('Opened GitHub Bug Report — full diagnostics copied to clipboard', 'info');
        }
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="feedback-modal-title"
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
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <h2
                id="feedback-modal-title"
                className="text-base font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                Feedback &amp; Bug Report
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Zero silent telemetry — nothing leaves your machine unless you send it.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close feedback modal"
              className="p-1.5 rounded-lg cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setTab('feedback')}
              className="pb-2.5 text-xs font-medium relative cursor-pointer transition-colors inline-flex items-center gap-1.5"
              style={{ color: tab === 'feedback' ? 'var(--text-primary)' : 'var(--text-muted)' }}
            >
              <Megaphone className="w-3.5 h-3.5" />
              <span>Share Feedback</span>
              {tab === 'feedback' && (
                <span
                  className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full"
                  style={{ backgroundColor: 'var(--accent-cyan)' }}
                />
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab('bug')}
              className="pb-2.5 text-xs font-medium relative cursor-pointer transition-colors inline-flex items-center gap-1.5"
              style={{ color: tab === 'bug' ? 'var(--text-primary)' : 'var(--text-muted)' }}
            >
              <Bug className="w-3.5 h-3.5" />
              <span>Report a Bug</span>
              {tab === 'bug' && (
                <span
                  className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full"
                  style={{ backgroundColor: 'var(--accent-cyan)' }}
                />
              )}
            </button>
          </div>
        </div>

        {/* Body */}
        {tab === 'feedback' ? (
          <div className="p-5 space-y-4 overflow-y-auto">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Feedback category">
              {FEEDBACK_CATEGORIES.map((item) => {
                const selected = item.id === category;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setCategory(item.id)}
                    className="px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer"
                    style={{
                      backgroundColor: selected ? 'var(--accent-cyan-soft)' : 'var(--bg-input)',
                      borderColor: selected
                        ? 'var(--accent-cyan-border)'
                        : 'var(--border-subtle)',
                      color: selected ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="feedback-friction-input"
                className="block text-xs font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                What workflow friction are you hitting, or what&apos;s on your mind?
              </label>
              <textarea
                id="feedback-friction-input"
                rows={3}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder={activeCategoryMeta.placeholder}
                className="w-full px-3 py-2 rounded-lg border text-xs outline-none resize-y leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="feedback-wish-input"
                className="block text-xs font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                What would make this 10x better? (Optional)
              </label>
              <textarea
                id="feedback-wish-input"
                rows={2}
                value={wish}
                onChange={(e) => setWish(e.target.value)}
                placeholder="e.g. Group running ports at the top, or auto-detect Docker Compose…"
                className="w-full px-3 py-2 rounded-lg border text-xs outline-none resize-y leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <p className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
              Pre-fills OS &amp; version: v{appVersion} · {osLabel}
              {arch ? ` (${arch})` : ''}
            </p>
          </div>
        ) : (
          <div className="p-5 space-y-4 overflow-y-auto">
            <div className="space-y-1.5">
              <label
                htmlFor="bug-summary-input"
                className="block text-xs font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                Short summary
              </label>
              <input
                id="bug-summary-input"
                type="text"
                value={bugSummary}
                onChange={(e) => setBugSummary(e.target.value)}
                placeholder="e.g. Python venv service didn't detect port on macOS"
                className="w-full h-9 px-3 rounded-lg border text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="bug-details-input"
                className="block text-xs font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                What happened &amp; steps to reproduce
              </label>
              <textarea
                id="bug-details-input"
                rows={3}
                value={bugDetails}
                onChange={(e) => setBugDetails(e.target.value)}
                placeholder="What were you trying to start or click, and what happened instead?"
                className="w-full px-3 py-2 rounded-lg border text-xs outline-none resize-y leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {/* Scrubbed Local Diagnostics */}
            <div
              className="rounded-lg border overflow-hidden"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div
                className="px-3 py-2 border-b flex items-center justify-between gap-2"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: 'var(--accent-emerald)' }}
                    />
                    <span
                      className="text-xs font-medium truncate"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      Scrubbed Local Diagnostics
                    </span>
                  </div>
                  <p className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                    Home paths replaced with ~ · No .env secrets
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={loadingDiagnostics}
                    onClick={() => void loadDiagnostics()}
                    aria-label="Refresh diagnostics"
                    title="Refresh diagnostics"
                    className="h-7 w-7 rounded-md border inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${loadingDiagnostics ? 'animate-spin' : ''}`}
                    />
                  </button>

                  <button
                    type="button"
                    disabled={!diagnostics?.markdown}
                    onClick={() => void handleCopyDiagnostics()}
                    className="h-7 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: copied ? 'var(--accent-emerald-soft)' : 'var(--bg-surface)',
                      borderColor: copied
                        ? 'var(--accent-emerald-border)'
                        : 'var(--border-strong)',
                      color: copied ? 'var(--accent-emerald)' : 'var(--text-primary)',
                    }}
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied!' : 'Copy Diagnostics'}</span>
                  </button>
                </div>
              </div>

              <pre
                className="max-h-36 overflow-y-auto p-3 text-[11px] font-mono whitespace-pre-wrap break-words m-0 leading-relaxed"
                style={{
                  color:
                    diagnosticsError && !diagnostics?.markdown
                      ? 'var(--accent-red)'
                      : 'var(--text-secondary)',
                }}
              >
                {diagnostics?.markdown
                  ? diagnostics.markdown
                  : diagnosticsError
                    ? diagnosticsError
                    : 'Loading local diagnostics…'}
              </pre>
            </div>

            <label className="inline-flex items-center gap-2 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeDiagnostics}
                onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                className="rounded cursor-pointer"
                style={{ accentColor: 'var(--accent-cyan)' }}
              />
              <span style={{ color: 'var(--text-secondary)' }}>
                Include diagnostics in GitHub bug report
              </span>
            </label>
          </div>
        )}

        {/* Footer */}
        <div
          className="px-5 py-3.5 border-t flex items-center justify-end gap-2 shrink-0 flex-wrap"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {tab === 'feedback' ? (
            tallyUrl ? (
              <>
                <button
                  type="button"
                  onClick={handleOpenGitHubFeature}
                  className="h-9 px-3.5 rounded-lg text-xs font-medium border cursor-pointer hover:opacity-90"
                  style={{
                    backgroundColor: 'transparent',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Open Feature Request on GitHub ↗
                </button>
                <button
                  type="button"
                  onClick={() => openExternal(tallyUrl)}
                  className="h-9 px-4 rounded-lg text-xs font-semibold cursor-pointer hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--accent-emerald)',
                    color: '#ffffff',
                  }}
                >
                  Open Quick Feedback Form ↗
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleOpenGitHubFeature}
                className="h-9 px-4 rounded-lg text-xs font-semibold cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: 'var(--accent-emerald)',
                  color: '#ffffff',
                }}
              >
                Open Feature Request on GitHub ↗
              </button>
            )
          ) : (
            <>
              <button
                type="button"
                disabled={!diagnostics?.markdown}
                onClick={() => void handleCopyDiagnostics()}
                className="h-9 px-3.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 hover:opacity-90"
                style={{
                  backgroundColor: copied ? 'var(--accent-emerald-soft)' : 'transparent',
                  borderColor: copied ? 'var(--accent-emerald-border)' : 'var(--border-strong)',
                  color: copied ? 'var(--accent-emerald)' : 'var(--text-secondary)',
                }}
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied!' : 'Copy Diagnostics'}</span>
              </button>
              <button
                type="button"
                onClick={handleOpenGitHubBug}
                className="h-9 px-4 rounded-lg text-xs font-semibold cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: 'var(--accent-emerald)',
                  color: '#ffffff',
                }}
              >
                Open Bug Report on GitHub ↗
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
