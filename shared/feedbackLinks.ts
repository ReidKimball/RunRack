import type { FeedbackCategory } from './types.js';

export const GITHUB_REPO_URL = 'https://github.com/ReidKimball/Dev-Launcher';

/**
 * Optional 30-second Tally feedback form URL (e.g. 'https://tally.so/r/xxxxxx').
 * When set to a non-empty URL, the Share Feedback tab surfaces a primary
 * 1-click "Open Quick Feedback Form" action that passes version, OS, arch,
 * category, and typed feedback via URL query parameters with no GitHub login required.
 */
export const TALLY_FEEDBACK_URL = '';

export type GitHubOsOption = 'Windows' | 'macOS' | 'Linux' | 'Other';

export function platformToGitHubOsOption(platform: string): GitHubOsOption {
  const normalized = platform.trim().toLowerCase();
  if (normalized === 'win32' || normalized.startsWith('win')) return 'Windows';
  if (normalized === 'darwin' || normalized.includes('mac')) return 'macOS';
  if (normalized === 'linux') return 'Linux';
  return 'Other';
}

export function formatVersionWithArch(appVersion: string, arch?: string): string {
  const cleanVersion = appVersion.trim() || '2.0.0';
  const cleanArch = arch?.trim();
  return cleanArch ? `${cleanVersion} (${cleanArch})` : cleanVersion;
}

export interface TallyFeedbackUrlParams {
  baseUrl?: string;
  appVersion: string;
  platform: string;
  arch?: string;
  category?: FeedbackCategory;
  feedback?: string;
  wish?: string;
}

export function buildTallyFeedbackUrl(params: TallyFeedbackUrlParams): string | null {
  const rawBase = (params.baseUrl ?? TALLY_FEEDBACK_URL).trim();
  if (!rawBase) return null;

  let url: URL;
  try {
    url = new URL(rawBase);
  } catch {
    return null;
  }

  url.searchParams.set('v', params.appVersion.trim() || '2.0.0');
  url.searchParams.set('os', params.platform.trim() || 'unknown');
  if (params.arch?.trim()) {
    url.searchParams.set('arch', params.arch.trim());
  }
  if (params.category) {
    url.searchParams.set('category', params.category);
  }
  if (params.feedback?.trim()) {
    url.searchParams.set('feedback', params.feedback.trim());
  }
  if (params.wish?.trim()) {
    url.searchParams.set('wish', params.wish.trim());
  }

  return url.toString();
}

export interface GitHubFeatureUrlParams {
  repoUrl?: string;
  title?: string;
  category?: FeedbackCategory;
  friction?: string;
  idealFlow?: string;
  appVersion: string;
  platform: string;
  arch?: string;
}

function defaultFeatureTitle(category?: FeedbackCategory, friction?: string): string {
  const firstLine = (friction ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) return '';
  const snippet = firstLine.length > 72 ? `${firstLine.slice(0, 69).trimEnd()}...` : firstLine;
  const prefix =
    category === 'workflow-friction'
      ? '[Workflow] '
      : category === 'general'
        ? '[Feedback] '
        : '[Idea] ';
  return `${prefix}${snippet}`;
}

export function buildGitHubFeatureUrl(params: GitHubFeatureUrlParams): string {
  const baseRepo = (params.repoUrl ?? GITHUB_REPO_URL).replace(/\/+$/, '');
  const url = new URL(`${baseRepo}/issues/new`);
  url.searchParams.set('template', 'feature_request.yml');

  const computedTitle = params.title?.trim() || defaultFeatureTitle(params.category, params.friction);
  if (computedTitle) {
    url.searchParams.set('title', computedTitle);
  }
  if (params.friction?.trim()) {
    url.searchParams.set('friction', params.friction.trim());
  }
  if (params.idealFlow?.trim()) {
    url.searchParams.set('ideal-flow', params.idealFlow.trim());
  }
  url.searchParams.set('os', platformToGitHubOsOption(params.platform));
  url.searchParams.set('version', formatVersionWithArch(params.appVersion, params.arch));

  return url.toString();
}

export interface GitHubBugUrlParams {
  repoUrl?: string;
  title?: string;
  whatHappened?: string;
  steps?: string;
  appVersion: string;
  platform: string;
  arch?: string;
  includeDiagnostics?: boolean;
  diagnosticsMarkdown?: string;
  maxUrlLength?: number;
}

export interface BuiltBugUrl {
  url: string;
  diagnosticsTruncated: boolean;
}

const DEFAULT_MAX_GITHUB_URL_LENGTH = 6500;
const TRUNCATION_NOTICE =
  '\n\n...(diagnostics truncated to fit URL limit — full scrubbed output copied to clipboard via Copy Diagnostics)';

export function buildGitHubBugUrl(params: GitHubBugUrlParams): BuiltBugUrl {
  const baseRepo = (params.repoUrl ?? GITHUB_REPO_URL).replace(/\/+$/, '');
  const maxUrlLength = params.maxUrlLength ?? DEFAULT_MAX_GITHUB_URL_LENGTH;

  const makeUrl = (diagnosticsValue?: string): string => {
    const url = new URL(`${baseRepo}/issues/new`);
    url.searchParams.set('template', 'bug_report.yml');
    if (params.title?.trim()) {
      const rawTitle = params.title.trim();
      const prefixed = rawTitle.toLowerCase().startsWith('[bug]') ? rawTitle : `[Bug] ${rawTitle}`;
      url.searchParams.set('title', prefixed);
    }
    if (params.whatHappened?.trim()) {
      url.searchParams.set('what-happened', params.whatHappened.trim());
    }
    if (params.steps?.trim()) {
      url.searchParams.set('steps', params.steps.trim());
    }
    url.searchParams.set('os', platformToGitHubOsOption(params.platform));
    url.searchParams.set('version', formatVersionWithArch(params.appVersion, params.arch));
    if (diagnosticsValue) {
      url.searchParams.set('diagnostics', diagnosticsValue);
    }
    return url.toString();
  };

  const rawDiag =
    params.includeDiagnostics !== false ? params.diagnosticsMarkdown?.trim() ?? '' : '';
  if (!rawDiag) {
    return { url: makeUrl(undefined), diagnosticsTruncated: false };
  }

  const fullUrl = makeUrl(rawDiag);
  if (fullUrl.length <= maxUrlLength) {
    return { url: fullUrl, diagnosticsTruncated: false };
  }

  // Binary search the longest prefix of rawDiag that fits within maxUrlLength
  let low = 0;
  let high = rawDiag.length;
  let best = '';

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = `${rawDiag.slice(0, mid).trimEnd()}${TRUNCATION_NOTICE}`;
    if (makeUrl(candidate).length <= maxUrlLength) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  if (!best) {
    return {
      url: makeUrl('Paste full scrubbed diagnostics from Copy Diagnostics.'),
      diagnosticsTruncated: true,
    };
  }

  return { url: makeUrl(best), diagnosticsTruncated: true };
}
