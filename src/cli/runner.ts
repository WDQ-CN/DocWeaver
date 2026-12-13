import ora from 'ora';
import { prepareContext } from '../core/pipeline';
import type { PrepareContextOptions } from '../core/pipeline';
import { generateReadme } from '../core/generator';
import { estimateTokens } from '../utils/token';
import { detectReadmeLanguage } from '../utils/language';
import type { ProjectContext, ProjectMetadata } from '../types/context';

export function buildContextOptions(
  options: { language?: string; template?: string },
  existingContent?: string,
): PrepareContextOptions {
  const extraMeta: Partial<ProjectMetadata> = {};
  if (options.template) extraMeta.template = options.template.toLowerCase();
  if (options.language) {
    const base = options.language.toLowerCase().replace(/_/g, '-').split('-')[0];
    if (base !== 'en' && base !== 'zh') {
      console.warn(`⚠️ 暂不支持语言 "${options.language}"，已回退到 zh`);
    }
    extraMeta.language = base === 'en' ? 'en' : 'zh';
  } else if (existingContent) {
    extraMeta.language = detectReadmeLanguage(existingContent);
  }
  return { extraMeta };
}

export function loadProjectContext(cwd: string, options?: PrepareContextOptions): ProjectContext {
  try {
    return prepareContext(cwd, options).context;
  } catch (err) {
    throw new Error(`扫描项目失败: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export interface GeneratedDoc {
  content: string;
  inputTokens: number;
  outputTokens: number;
  elapsed: string;
}

export async function runGeneration(context: ProjectContext): Promise<GeneratedDoc> {
  const startTime = Date.now();
  console.log('🤖 生成中...');
  const spinner = ora('🧶 Weaving your docs...').start();

  let content: string;
  try {
    content = await generateReadme(context);
    spinner.succeed('文档生成完成');
  } catch (err) {
    spinner.fail('文档生成失败');
    throw err;
  }

  return {
    content,
    inputTokens: context.totalTokens,
    outputTokens: estimateTokens(content),
    elapsed: ((Date.now() - startTime) / 1000).toFixed(1),
  };
}

export function printGenerationStats(doc: GeneratedDoc): void {
  console.log(`📊 Token 消耗: Input ${doc.inputTokens} / Output ~${doc.outputTokens}`);
  console.log(`⏱️  耗时: ${doc.elapsed}s`);
}
