import { Megaphone, Moon, Search, Settings, Sun } from 'lucide-react';

interface TopBarProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenCommandPalette: () => void;
  onOpenFeedback: () => void;
  onOpenSettings: () => void;
}

export function TopBar({
  theme,
  onToggleTheme,
  onOpenCommandPalette,
  onOpenFeedback,
  onOpenSettings,
}: TopBarProps) {
  const nextThemeLabel = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  const isMac =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);
  const shortcutLabel = isMac ? '⌘K' : 'Ctrl K';

  return (
    <header
      className="h-14 shrink-0 flex items-center justify-between px-4 sm:px-5 border-b select-none"
      style={{
        backgroundColor: 'var(--bg-topbar)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Left: Logo + Brand */}
      <div className="flex items-center gap-2.5 min-w-0">
        <svg
          width="26"
          height="26"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <defs>
            <clipPath id="topbar-rr-body-clip">
              <rect x="5" y="5" width="54" height="54" rx="12" />
            </clipPath>
            <clipPath id="topbar-rr-pill-clip">
              <rect x="15" y="36.5" width="34" height="15" rx="7.5" />
            </clipPath>
            <clipPath id="topbar-rr-knob-clip">
              <circle cx="41.5" cy="44" r="5.25" />
            </clipPath>
          </defs>
          <rect x="2" y="2" width="60" height="60" rx="15" fill="#090C10" />
          <g clipPath="url(#topbar-rr-body-clip)">
            <rect x="5" y="5" width="54" height="54" fill="#0E131C" />
            <rect x="5" y="5" width="54" height="50.5" rx="12" fill="#46556E" />
            <rect x="5" y="7.8" width="54" height="47.7" rx="11" fill="#181F2C" />
          </g>
          <polyline
            points="17.4,15.5 26.2,22.6 17.4,29.7"
            stroke="#10B981"
            strokeWidth="4.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <polyline
            points="17.4,13.8 26.2,20.9 17.4,28"
            stroke="#FFFFFF"
            strokeWidth="4.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1="31.2"
            y1="29.7"
            x2="44.2"
            y2="29.7"
            stroke="#10B981"
            strokeWidth="4.8"
            strokeLinecap="round"
          />
          <line
            x1="31.2"
            y1="28"
            x2="44.2"
            y2="28"
            stroke="#FFFFFF"
            strokeWidth="4.8"
            strokeLinecap="round"
          />
          <g clipPath="url(#topbar-rr-pill-clip)">
            <rect x="15" y="36.5" width="34" height="15" fill="#059669" />
            <rect x="15" y="36.5" width="34" height="13.3" rx="6.65" fill="#10B981" />
            <circle cx="41.5" cy="45.1" r="5.35" fill="#047857" />
          </g>
          <g clipPath="url(#topbar-rr-knob-clip)">
            <circle cx="41.5" cy="44" r="5.25" fill="#CBD5E1" />
            <circle cx="41.5" cy="42.7" r="5.25" fill="#FFFFFF" />
          </g>
        </svg>
        <span
          className="font-semibold text-[15px] tracking-tight truncate"
          style={{ color: 'var(--text-primary)' }}
        >
          RunRack
        </span>
      </div>

      {/* Center: Command Search Trigger */}
      <button
        type="button"
        onClick={onOpenCommandPalette}
        className="w-full max-w-[340px] mx-4 h-9 px-3 rounded-lg border flex items-center justify-between gap-2 text-sm transition-colors cursor-pointer"
        style={{
          backgroundColor: 'var(--bg-input)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-muted)',
        }}
        title={`Search or launch a project (${shortcutLabel})`}
      >
        <span className="flex items-center gap-2 truncate">
          <Search className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Search or launch...</span>
        </span>
        <kbd
          className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono border shrink-0"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          {shortcutLabel}
        </kbd>
      </button>

      {/* Right: Single Destination-Action Theme Button + Settings */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenFeedback}
          title="Send feedback or report a bug"
          aria-label="Send feedback or report a bug"
          className="h-9 w-9 rounded-lg border flex items-center justify-center transition-colors cursor-pointer hover:opacity-90"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-secondary)',
          }}
        >
          <Megaphone className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={nextThemeLabel}
          aria-label={nextThemeLabel}
          className="h-9 w-9 rounded-lg border flex items-center justify-center transition-colors cursor-pointer hover:opacity-90"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-secondary)',
          }}
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings & root folders"
          className="h-9 px-3 rounded-lg border flex items-center gap-1.5 text-sm font-medium transition-colors cursor-pointer hover:opacity-90"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-secondary)',
          }}
        >
          <Settings className="w-4 h-4" />
          <span className="hidden sm:inline">Settings</span>
        </button>
      </div>
    </header>
  );
}
