import path from 'path';
import fs from 'fs-extra';
import {
  buildContextOptions,
  loadProjectContext,
  runGeneration,
  printGenerationStats,
} from './runner';
import { mergeUpdate, hasDocWeaverBlocks, alignLineEndings } from '../core/merger';
import { getDocweaverAltPath, getExcludedOutputPaths, resolveOutputTarget } from '../utils/output';

export async function updateCommand(options: {
  force?: boolean;
  preview?: boolean;
  dryRun?: boolean;
  output?: string;
  template?: string;
  language?: string;
}): Promise<void> {
  const preview = Boolean(options.preview || options.dryRun);
  const cwd = process.cwd();
  const outputPath = options.output || 'README.md';
  const { fullPath: readmePath, oldContent } = resolveOutputTarget(cwd, outputPath);

  const contextOptions = buildContextOptions(options, oldContent);
  contextOptions.excludePaths = getExcludedOutputPaths(cwd, outputPath);
  const context = loadProjectContext(cwd, contextOptions);
  const doc = await runGeneration(context);
  const newContent = doc.content;

  if (!oldContent) {
    if (preview) {
      console.log('\n--- 预览 ---\n');
      console.log(newContent);
      printGenerationStats(doc);
      return;
    }
    fs.ensureDirSync(path.dirname(readmePath));
    fs.writeFileSync(readmePath, newContent, 'utf-8');
    console.log(`✨ ${outputPath} 已生成`);
    printGenerationStats(doc);
    return;
  }

  // 手写 README 不含区块标记：默认不覆盖，避免丢失人工内容
  if (!options.force && !hasDocWeaverBlocks(oldContent)) {
    const altName = getDocweaverAltPath(outputPath);
    const altContent = alignLineEndings(newContent, oldContent);
    if (preview) {
      console.log(
        `\n--- 预览（${outputPath} 未包含 DocWeaver 标记，update 将输出到 ${altName}） ---\n`,
      );
      console.log(altContent);
      printGenerationStats(doc);
      return;
    }
    const altPath = path.join(cwd, altName);
    fs.ensureDirSync(path.dirname(altPath));
    fs.writeFileSync(altPath, altContent, 'utf-8');
    console.log(`⚠️ ${outputPath} 未包含 DocWeaver 标记，为避免覆盖手写文档，已输出到 ${altName}`);
    console.log(`   确认无误后手动替换，或使用 --force 直接覆盖 ${outputPath}`);
    printGenerationStats(doc);
    return;
  }

  const merged = options.force
    ? alignLineEndings(newContent, oldContent)
    : mergeUpdate(oldContent, newContent);

  if (preview) {
    console.log('\n--- 预览变更 ---\n');
    console.log(merged);
    printGenerationStats(doc);
    return;
  }

  if (merged === oldContent) {
    console.log(`✨ ${outputPath} 内容无变化，未写入文件`);
    printGenerationStats(doc);
    return;
  }

  fs.ensureDirSync(path.dirname(readmePath));
  fs.writeFileSync(readmePath, merged, 'utf-8');
  console.log(`✨ ${outputPath} 已更新`);
  printGenerationStats(doc);
}
