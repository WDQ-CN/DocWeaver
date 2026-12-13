import { ScanFileItem } from '../types/context';
import { estimateTokens } from './token';

const ENTRY_BASENAME =
  /^(?:index|main|app|server|__init__|lib|mod|program|application|bootstrap|cli)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|py|go|rs|kt|kts|java|c|cc|cpp|cxx|cs|rb|php|swift|dart|scala|lua|vue|svelte|ex|exs)$/;

const CONFIG_BASENAMES = new Set([
  '.env.example',
  '.gitignore',
  '.ignore',
  '.node-version',
  '.nvmrc',
  '.python-version',
  '.tool-versions',
  'build.gradle',
  'build.gradle.kts',
  'cargo.toml',
  'composer.json',
  'docker-compose.yaml',
  'docker-compose.yml',
  'dockerfile',
  'environment.yaml',
  'environment.yml',
  'go.mod',
  'gradle.properties',
  'makefile',
  'package.json',
  'pipfile',
  'pom.xml',
  'pubspec.yaml',
  'pyproject.toml',
  'requirements.txt',
  'setup.cfg',
  'setup.py',
  'settings.gradle',
  'settings.gradle.kts',
  'tsconfig.json',
]);

function classifyPriority(file: ScanFileItem): number {
  const p = file.path;
  const lowerPath = p.toLowerCase();
  const basename = lowerPath.split('/').pop() || '';

  // P1: Entry files
  if (ENTRY_BASENAME.test(basename)) {
    return 1;
  }

  // P2: Route/API files
  if (/\b(routes?|router|api|controllers?|handlers?|endpoints?|views?|pages?)\//.test(lowerPath)) {
    return 2;
  }

  // P3: Config files
  if (
    CONFIG_BASENAMES.has(basename) ||
    /^requirements(?:[-_].*)?\.txt$/.test(basename) ||
    basename.startsWith('tsconfig.') ||
    /\.config\./.test(basename)
  ) {
    return 3;
  }

  // P4: Model/Domain files
  if (/\b(models?|entities?|schemas?|types?|interfaces?|domain)\//.test(lowerPath)) {
    return 4;
  }

  // P5: Everything else
  return 5;
}

function truncateContentToFit(content: string, maxTokens: number): string {
  const lines = content.split('\n');
  const kept: string[] = [];
  let tokens = 0;

  for (const line of lines) {
    const lineTokens = estimateTokens(line + '\n');
    if (tokens + lineTokens > maxTokens) break;
    kept.push(line);
    tokens += lineTokens;
  }

  return kept.length > 0 ? kept.join('\n') : lines[0] || '';
}

const MIN_PARTIAL_REMAINING = 500;
const PARTIAL_BUDGET_RATIO = 0.5;
const TRUNCATION_MARKER = '\n// ... truncated ...';

export function truncateSnippetsByPriority(
  snippets: ScanFileItem[],
  maxTokens: number,
): { snippets: ScanFileItem[]; totalTokens: number } {
  const sorted = [...snippets].sort((a, b) => classifyPriority(a) - classifyPriority(b));

  let cumulative = 0;
  const kept: ScanFileItem[] = [];

  // 贪心跳过放不下的文件而不是直接终止，避免单个超大文件挤掉全部后续上下文
  for (const snippet of sorted) {
    const tokens = estimateTokens(snippet.content);
    if (cumulative + tokens <= maxTokens) {
      kept.push(snippet);
      cumulative += tokens;
      continue;
    }

    // 剩余预算充足时，保留高优先级超大文件的截断前缀，而不是完全丢弃
    const remaining = maxTokens - cumulative;
    if (remaining < MIN_PARTIAL_REMAINING) continue;

    const allowance = Math.floor(remaining * PARTIAL_BUDGET_RATIO);
    const truncated = truncateContentToFit(snippet.content, allowance);
    if (!truncated.trim()) continue;

    // 预算允许时附加截断标记，避免模型误以为文件内容已完整
    const withMarker = truncated + TRUNCATION_MARKER;
    const content =
      estimateTokens(withMarker) <= remaining && withMarker.length <= snippet.content.length
        ? withMarker
        : truncated;
    const used = estimateTokens(content);
    if (used > 0 && used <= remaining) {
      kept.push({ ...snippet, content });
      cumulative += used;
    }
  }

  // 所有文件都超限时，至少保留优先级最高文件的可用前缀
  if (kept.length === 0 && sorted.length > 0) {
    const truncated = truncateContentToFit(sorted[0].content, maxTokens);
    kept.push({ ...sorted[0], content: truncated });
    cumulative = estimateTokens(truncated);
  }

  return { snippets: kept, totalTokens: cumulative };
}
