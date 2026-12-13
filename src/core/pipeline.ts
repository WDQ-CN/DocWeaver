import { scanProject } from './scanner';
import { parseAllMetadata } from './parser';
import { redactContent } from '../security/redactor';
import { estimateTokens } from '../utils/token';
import { truncateSnippetsByPriority } from '../utils/truncate';
import { isLockfile } from '../utils/files';
import { readPositiveInt, envPositiveInt } from '../utils/env';
import { ProjectContext, ProjectMetadata, ScanFileItem } from '../types/context';
import { TOKEN } from '../config';

export interface PrepareContextOptions {
  maxTokens?: number;
  maxContentFiles?: number;
  maxTreeLines?: number;
  extraMeta?: Partial<ProjectMetadata>;
  excludePaths?: string[];
}

function truncateTree(tree: string, english: boolean): string {
  if (tree.length <= TOKEN.MAX_TREE_CHARS) return tree;
  const cut = tree.lastIndexOf('\n', TOKEN.MAX_TREE_CHARS);
  const end = cut > 0 ? cut : TOKEN.MAX_TREE_CHARS;
  const note = english ? '\n... (directory tree truncated)' : '\n... (目录树已截断)';
  return tree.slice(0, end) + note;
}

function resolveTokenBudget(override?: number): number {
  return readPositiveInt(override) ?? envPositiveInt('DOCWEAVER_MAX_TOKENS', TOKEN.BUDGET);
}

function resolveMaxContentFiles(override?: number): number | undefined {
  return readPositiveInt(override) ?? readPositiveInt(process.env.DOCWEAVER_MAX_FILES);
}

function resolveMaxTreeLines(override?: number): number | undefined {
  return readPositiveInt(override) ?? readPositiveInt(process.env.DOCWEAVER_MAX_TREE_LINES);
}

export function prepareContext(
  cwd: string,
  options: PrepareContextOptions = {},
): { context: ProjectContext; totalRedactions: number } {
  const maxTokens = resolveTokenBudget(options.maxTokens);

  const { snippets: files, tree: rawTree } = scanProject(cwd, {
    excludePaths: options.excludePaths,
    maxContentFiles: resolveMaxContentFiles(options.maxContentFiles),
    maxTreeLines: resolveMaxTreeLines(options.maxTreeLines),
  });
  const english = options.extraMeta?.language?.toLowerCase() === 'en';
  const tree = truncateTree(rawTree, english);

  let totalRedactions = 0;

  const redacted: ScanFileItem[] = files.map((f) => {
    const { cleanContent, redactCount } = redactContent(f.content);
    totalRedactions += redactCount;
    if (redactCount > 0) {
      console.log(`⚠️ 已脱敏 ${redactCount} 处敏感信息: ${f.path}`);
    }
    return { ...f, content: cleanContent };
  });

  if (totalRedactions === 0) {
    console.log('✅ 未发现敏感信息');
  } else {
    console.log(`🔒 共脱敏 ${totalRedactions} 处敏感信息`);
  }

  // 先从完整文件列表解析元数据，锁文件/许可证文件不作为代码上下文送入 LLM
  const metadata = parseAllMetadata(redacted);
  const contentFiles = redacted.filter(
    (f) =>
      !isLockfile(f.path) &&
      !/^(?:licen[cs]e|copying)(?:[-_][a-z0-9]+)*(?:\.(?:md|markdown|txt))?$/i.test(
        f.path.split('/').pop() || '',
      ),
  );

  const totalTokens = contentFiles.reduce((sum, f) => sum + estimateTokens(f.content), 0);

  let finalSnippets = contentFiles;
  let finalTokens = totalTokens;

  if (totalTokens > maxTokens) {
    const result = truncateSnippetsByPriority(contentFiles, maxTokens);
    finalSnippets = result.snippets;
    finalTokens = result.totalTokens;
    console.log(`⚠️ Token 预估超限，已启用精简模式 (保留 ${finalSnippets.length} 个文件)`);
  }

  if (options.extraMeta) {
    Object.assign(metadata, options.extraMeta);
    // 英文输出时避免中文占位符混入提示词
    if (options.extraMeta.language?.toLowerCase() === 'en' && metadata.name === '待补充') {
      metadata.name = 'TBD';
    }
  }

  const context: ProjectContext = {
    tree,
    metadata,
    snippets: finalSnippets,
    totalTokens: finalTokens,
  };

  return { context, totalRedactions };
}
