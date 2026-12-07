import type { FeedbackCategory } from './types.js';

// Kept pointing at the current GitHub repo name; GitHub automatically redirects
// once the repository is renamed to RunRack on github.com (changing early would 404).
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

export function truncateAtWordBoundary(text: string, maxChars = 140): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;

  // Prefer ending cleanly at the first sentence if it fits reasonably
  const sentenceMatch = normalized.slice(0, maxChars).match(/^(.+?[.!?])\s/);
  if (sentenceMatch && sentenceMatch[1].length >= 24) {
    return sentenceMatch[1];
  }

  const slice = normalized.slice(0, Math.max(1, maxChars - 3));
  const lastSpace = slice.lastIndexOf(' ');
  const cleanCut = lastSpace >= Math.floor(slice.length * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cleanCut.trimEnd()}...`;
}

function formatEnvironmentSection(params: {
  appVersion: string;
  platform: string;
  arch?: string;
}): string {
  const osLabel = platformToGitHubOsOption(params.platform);
  const rawPlatform = params.platform.trim() || 'unknown';
  const archDetail = params.arch?.trim() ? `${rawPlatform} · ${params.arch.trim()}` : rawPlatform;
  const cleanVersion = params.appVersion.trim() || '2.0.0';

  return [
    '### Environment',
    `- **OS:** ${osLabel} (\`${archDetail}\`)`,
    `- **App Version:** \`${cleanVersion}\``,
  ].join('\n');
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

function categoryPrefix(category?: FeedbackCategory): string {
  if (category === 'workflow-friction') return '[Workflow] ';
  if (category === 'general') return '[Feedback] ';
  return '[Idea] ';
}

function categoryHeading(category?: FeedbackCategory): string {
  if (category === 'workflow-friction') return '### Workflow Friction';
  if (category === 'general') return '### Feedback';
  return '### Feature Idea / Problem';
}

function defaultFeatureTitle(category?: FeedbackCategory, friction?: string): string {
  const prefix = categoryPrefix(category);
  const firstLine = (friction ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) return prefix;
  return `${prefix}${truncateAtWordBoundary(firstLine, 140)}`;
}

export function buildGitHubFeatureUrl(params: GitHubFeatureUrlParams): string {
  const baseRepo = (params.repoUrl ?? GITHUB_REPO_URL).replace(/\/+$/, '');
  const url = new URL(`${baseRepo}/issues/new`);
  url.searchParams.set('labels', 'enhancement');

  const computedTitle =
    params.title?.trim() || defaultFeatureTitle(params.category, params.friction);
  if (computedTitle) {
    url.searchParams.set('title', computedTitle);
  }

  const sections: string[] = [];
  const fullFriction = params.friction?.trim();
  sections.push(
    `${categoryHeading(params.category)}\n${fullFriction || '_Describe the workflow friction or idea here..._'}`
  );

  if (params.idealFlow?.trim()) {
    sections.push(`### What Would Make This 10x Better?\n${params.idealFlow.trim()}`);
  }

  sections.push(
    formatEnvironmentSection({
      appVersion: params.appVersion,
      platform: params.platform,
      arch: params.arch,
    })
  );

  url.searchParams.set('body', sections.join('\n\n'));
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

function defaultBugTitle(title?: string, whatHappened?: string): string {
  const rawTitle = title?.trim();
  if (rawTitle) {
    return rawTitle.toLowerCase().startsWith('[bug]') ? rawTitle : `[Bug] ${rawTitle}`;
  }
  const firstLine = (whatHappened ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) return '[Bug] ';
  return `[Bug] ${truncateAtWordBoundary(firstLine, 140)}`;
}

export function buildGitHubBugUrl(params: GitHubBugUrlParams): BuiltBugUrl {
  const baseRepo = (params.repoUrl ?? GITHUB_REPO_URL).replace(/\/+$/, '');
  const maxUrlLength = params.maxUrlLength ?? DEFAULT_MAX_GITHUB_URL_LENGTH;

  const computedTitle = defaultBugTitle(params.title, params.whatHappened);
  const baseSections: string[] = [
    `### What Happened\n${params.whatHappened?.trim() || '_Describe what happened and what you expected..._'}`,
  ];
  if (params.steps?.trim()) {
    baseSections.push(`### Steps to Reproduce\n${params.steps.trim()}`);
  }

  const makeUrl = (diagnosticsSection?: string): string => {
    const url = new URL(`${baseRepo}/issues/new`);
    url.searchParams.set('labels', 'bug');
    url.searchParams.set('title', computedTitle);

    const sections = [...baseSections];
    if (diagnosticsSection) {
      sections.push(diagnosticsSection);
    } else {
      sections.push(
        formatEnvironmentSection({
          appVersion: params.appVersion,
          platform: params.platform,
          arch: params.arch,
        })
      );
    }
    url.searchParams.set('body', sections.join('\n\n'));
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
  // (never truncating the user's bug description sections!)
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
    const fallbackDiag = `${formatEnvironmentSection({
      appVersion: params.appVersion,
      platform: params.platform,
      arch: params.arch,
    })}\n\n### Scrubbed Diagnostics\n_Full scrubbed diagnostics copied to clipboard — press Ctrl+V / Cmd+V to paste._`;
    return {
      url: makeUrl(fallbackDiag),
      diagnosticsTruncated: true,
    };
  }

  return { url: makeUrl(best), diagnosticsTruncated: true };
}
