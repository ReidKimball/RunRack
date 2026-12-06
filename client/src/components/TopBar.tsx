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
          <polygon
            points="32,8 53,20 53,44 32,56 11,44 11,20"
            stroke="var(--accent-emerald)"
            strokeWidth="2.5"
            fill="var(--accent-emerald-soft)"
          />
          <line
            x1="32"
            y1="8"
            x2="32"
            y2="56"
            stroke="var(--accent-emerald)"
            strokeOpacity="0.55"
            strokeWidth="1.75"
          />
          <line
            x1="11"
            y1="20"
            x2="53"
            y2="44"
            stroke="var(--accent-emerald)"
            strokeOpacity="0.55"
            strokeWidth="1.75"
          />
          <line
            x1="53"
            y1="20"
            x2="11"
            y2="44"
            stroke="var(--accent-emerald)"
            strokeOpacity="0.55"
            strokeWidth="1.75"
          />
          <circle cx="32" cy="32" r="4" fill="var(--accent-emerald)" />
        </svg>
        <span
          className="font-semibold text-[15px] tracking-tight truncate"
          style={{ color: 'var(--text-primary)' }}
        >
          Dev Launcher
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
