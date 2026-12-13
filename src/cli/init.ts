import path from 'path';
import fs from 'fs-extra';
import {
  buildContextOptions,
  loadProjectContext,
  runGeneration,
  printGenerationStats,
} from './runner';
import { getDocweaverAltPath, getExcludedOutputPaths, assertFileTarget } from '../utils/output';
import { readUtf8Text } from '../utils/files';
import { alignLineEndings } from '../core/merger';

export async function initCommand(options: {
  output?: string;
  dryRun?: boolean;
  preview?: boolean;
  template?: string;
  language?: string;
}): Promise<void> {
  const dryRun = Boolean(options.dryRun || options.preview);
  const cwd = process.cwd();
  const outputPath = options.output || 'README.md';

  // 目标已存在且未显式指定语言时，沿用现有文档语言（与 update 保持一致）
  let existingContent: string | undefined;
  let targetExists = false;
  const existingPath = path.join(cwd, outputPath);
  try {
    targetExists = fs.existsSync(existingPath) && !fs.statSync(existingPath).isDirectory();
    if (targetExists) existingContent = readUtf8Text(existingPath);
  } catch {
    // 非 UTF-8 或不可读时忽略，后续按默认语言生成
  }

  const contextOptions = buildContextOptions(options, existingContent);
  contextOptions.excludePaths = getExcludedOutputPaths(cwd, outputPath);
  const context = loadProjectContext(cwd, contextOptions);
  const doc = await runGeneration(context);

  if (dryRun) {
    if (targetExists) {
      console.log(
        `\n--- 预览（${outputPath} 已存在，正式运行将输出为 ${getDocweaverAltPath(outputPath)}） ---\n`,
      );
    } else {
      console.log('\n--- 预览 ---\n');
    }
    console.log(doc.content);
    printGenerationStats(doc);
    return;
  }

  const existing = path.join(cwd, outputPath);
  assertFileTarget(existing, outputPath);
  fs.ensureDirSync(path.dirname(existing));

  let finalPath = existing;
  let finalLabel = outputPath;
  if (fs.existsSync(existing)) {
    const altName = getDocweaverAltPath(outputPath);
    const altPath = path.join(cwd, altName);
    const altContent = existingContent
      ? alignLineEndings(doc.content, existingContent)
      : doc.content;
    fs.writeFileSync(altPath, altContent, 'utf-8');
    finalPath = altPath;
    finalLabel = altName;
    console.log(`⚠️ 检测到 ${outputPath} 已存在，已输出为 ${altName}`);
    console.log('   如需在保留区块的前提下更新现有文档，请使用 `docweaver update`');
  } else {
    fs.writeFileSync(existing, doc.content, 'utf-8');
  }

  console.log(`✨ ${finalLabel} 已生成: ${finalPath}`);
  printGenerationStats(doc);
}
