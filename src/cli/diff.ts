import {
  buildContextOptions,
  loadProjectContext,
  runGeneration,
  printGenerationStats,
} from './runner';
import { getDiff } from '../core/differ';
import { mergeUpdate, hasDocWeaverBlocks, alignLineEndings } from '../core/merger';
import { getDocweaverAltPath, getExcludedOutputPaths, resolveOutputTarget } from '../utils/output';

export async function diffCommand(options: {
  source?: string;
  output?: string;
  template?: string;
  language?: string;
  exitCode?: boolean;
}): Promise<void> {
  const cwd = process.cwd();
  const sourcePath = options.source || options.output || 'README.md';
  const { oldContent } = resolveOutputTarget(cwd, sourcePath);

  const contextOptions = buildContextOptions(options, oldContent);
  contextOptions.excludePaths = getExcludedOutputPaths(cwd, sourcePath);
  const context = loadProjectContext(cwd, contextOptions);
  const doc = await runGeneration(context);
  const newContent = doc.content;

  if (!oldContent) {
    if (options.exitCode) process.exitCode = 1;
    console.log(`(未找到 ${sourcePath}，以下为新生成内容预览)\n`);
    console.log(newContent);
    printGenerationStats(doc);
    return;
  }

  // 与 update 的行为保持一致：带标记的 README 会走 merge 后再写入，未标记时按原文件行尾输出
  const hasBlocks = hasDocWeaverBlocks(oldContent);
  const diffTarget = hasBlocks
    ? mergeUpdate(oldContent, newContent)
    : alignLineEndings(newContent, oldContent);
  const changed = diffTarget !== oldContent;

  if (options.exitCode) {
    process.exitCode = changed ? 1 : 0;
  }

  if (!hasBlocks) {
    console.log(
      `⚠️ 当前 ${sourcePath} 未包含 DocWeaver 标记，update 不会覆盖它（将输出到 ${getDocweaverAltPath(sourcePath)}）。以下为与现有内容的差异参考：\n`,
    );
  }

  console.log('\n--- 变更差异 ---\n');
  if (!changed) {
    console.log('✅ 无差异');
  } else {
    console.log(getDiff(oldContent, diffTarget));
  }
  printGenerationStats(doc);
}
