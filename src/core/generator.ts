import { ProjectContext } from '../types/context';
import type { ProjectMetadata } from '../types/context';
import { generateDocs } from '../llm/client';
import { buildPrompt } from '../llm/prompt';
import { README_WRITER_RULES } from '../llm/templates';
import { ensureDocWeaverBlocks, normalizeDocWeaverBlocks } from './merger';
import { scanMarkdownLines, nonCodeLines } from '../utils/markdown';
import type { MarkdownLine } from '../utils/markdown';
import { GENERATOR } from '../config';

const {
  MIN_BADGES,
  MAX_BADGES,
  MAX_LINES,
  SMALL_PROJECT_LINES,
  MAX_DESC_LENGTH,
  MIN_DESC_LENGTH,
  FAQ_FIRST_QUARTER_RATIO,
} = GENERATOR;

function getInstallCommand(packageManager: string, english: boolean): string {
  const comment = english ? '# Install dependencies' : '# 安装依赖';
  const or = english ? '# or' : '# 或';
  const cmdMap: Record<string, string> = {
    npm: 'npm install',
    yarn: 'yarn install',
    pnpm: 'pnpm install',
    bun: 'bun install',
    go: 'go mod download',
    cargo: 'cargo build',
    'poetry/pip': `poetry install\n${or}\npip install -r requirements.txt`,
    poetry: 'poetry install',
    pip: 'pip install -r requirements.txt',
    pipenv: 'pipenv install',
    uv: 'uv sync',
    pdm: 'pdm install',
    composer: 'composer install',
    pub: 'dart pub get',
    maven: 'mvn install',
    gradle: 'gradle build',
  };
  return `${comment}\n${cmdMap[packageManager] || 'npm install'}`;
}

function getEcosystemBadge(metadata: ProjectMetadata): string {
  const pm = (metadata.packageManager || '').toLowerCase();

  if (!pm) {
    return '![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)';
  }
  if (pm === 'go') {
    const version = encodeURIComponent(metadata.goVersion || 'module');
    return `![Go](https://img.shields.io/badge/go-${version}-00ADD8)`;
  }
  if (pm === 'cargo') {
    const version = encodeURIComponent(metadata.rustVersion || 'crate');
    return `![Rust](https://img.shields.io/badge/rust-${version}-orange)`;
  }
  if (
    pm === 'pip' ||
    pm === 'poetry/pip' ||
    pm === 'poetry' ||
    pm === 'pipenv' ||
    pm === 'uv' ||
    pm === 'pdm'
  ) {
    const version = encodeURIComponent(metadata.pythonVersion || '3.x');
    return `![Python](https://img.shields.io/badge/python-${version}-blue)`;
  }
  if (pm === 'composer') {
    const version = encodeURIComponent(metadata.phpVersion || '8.x');
    return `![PHP](https://img.shields.io/badge/php-${version}-777BB4)`;
  }
  if (pm === 'pub') {
    const version = encodeURIComponent(metadata.dartVersion || '3.x');
    return `![Dart](https://img.shields.io/badge/dart-${version}-0175C2)`;
  }
  if (pm === 'maven' || pm === 'gradle') {
    const version = encodeURIComponent(metadata.javaVersion || '17+');
    return `![Java](https://img.shields.io/badge/java-${version}-red)`;
  }
  if (!metadata.nodeVersion) {
    return '![JavaScript](https://img.shields.io/badge/language-JavaScript-yellow)';
  }
  const node = encodeURIComponent(metadata.nodeVersion);
  return `![Node](https://img.shields.io/badge/node-${node}-brightgreen)`;
}

const BASH_BLOCK = /```(?:bash|sh|shell|zsh|console|powershell|pwsh|cmd)\b/i;

function hasCenteredHeader(content: string): boolean {
  return scanMarkdownLines(content).some(
    ({ line, isFence, inCode }) =>
      !isFence &&
      !inCode &&
      /^\s*<(?:div|p)[^>]*\balign\s*=\s*(?:["']center["']|center)(?=[\s>])/i.test(line),
  );
}

function headingLevel(line: string): number {
  const match = line.match(/^(#{1,6})\s+\S/);
  return match ? match[1].length : 0;
}

function sectionAfter(content: string, headingOffset: number, level: number): string {
  const lines: string[] = [];
  let started = false;

  for (const { line, offset, isFence, inCode } of scanMarkdownLines(content)) {
    if (!started) {
      if (offset === headingOffset) started = true;
      continue;
    }
    // 仅在同级或更高级标题处结束，保留 ### 安装 等子章节
    const currentLevel = isFence || inCode ? 0 : headingLevel(line);
    if (currentLevel > 0 && currentLevel <= level) break;
    lines.push(line);
  }

  return lines.join('\n');
}

function hasFaqAtBeginning(lines: MarkdownLine[]): boolean {
  const firstQuarter = Math.floor(lines.length * FAQ_FIRST_QUARTER_RATIO);
  return lines
    .slice(0, firstQuarter)
    .some(
      ({ line, isFence, inCode }) =>
        !isFence && !inCode && /^\s*#+\s*(常见问题|FAQ|Q&A|问答)/i.test(line),
    );
}

function proseOutsideFences(content: string): string {
  return nonCodeLines(content).join('\n');
}

function findInstallHeading(
  content: string,
): { offset: number; length: number; level: number } | null {
  for (const { line, offset, isFence, inCode } of scanMarkdownLines(content)) {
    if (isFence || inCode) continue;
    const isInstall =
      /^#{2,3}\s*(?:安装|快速开始|快速上手|开始使用)/i.test(line) ||
      /^#{2,3}\s*(?:Installation|Getting Started|Quick Start|Quickstart|Install)\b/i.test(line);
    if (isInstall) return { offset, length: line.length, level: headingLevel(line) };
  }
  return null;
}

const DESCRIPTION_HEADING =
  /^#{1,2}\s*(?:项目简介|项目介绍|项目说明|简介|介绍|Description|About|Overview|Introduction)(?:\s+#+)?\s*$/i;

// 图片、HTML、引用、表格、列表等块级内容不应被当作一句话简介
const NON_PROSE_LINE = /^(?:!\[|<|>|\||[-*+]\s|\d+\.\s|-{3,}$)/;

function findDescription(content: string): { start: number; length: number; text: string } | null {
  const lines = scanMarkdownLines(content);

  for (let i = 0; i < lines.length; i++) {
    const heading = lines[i];
    if (heading.isFence || heading.inCode || !DESCRIPTION_HEADING.test(heading.line)) {
      continue;
    }

    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j];
      if (line.isFence || line.inCode) break;
      if (!line.line.trim()) continue;
      if (/^#{1,6}\s/.test(line.line)) break;

      const text = line.line.trim();
      if (NON_PROSE_LINE.test(text)) continue;
      const start = line.offset + line.line.indexOf(text);
      return { start, length: text.length, text };
    }
  }

  return null;
}

function findDescriptionHeading(
  content: string,
): { offset: number; length: number; level: number } | null {
  for (const { line, offset, isFence, inCode } of scanMarkdownLines(content)) {
    if (isFence || inCode) continue;
    if (DESCRIPTION_HEADING.test(line)) {
      return { offset, length: line.length, level: headingLevel(line) };
    }
  }
  return null;
}

function findLicenseHeading(
  content: string,
): { offset: number; length: number; level: number } | null {
  for (const { line, offset, isFence, inCode } of scanMarkdownLines(content)) {
    if (isFence || inCode) continue;
    if (/^##\s+.*(?:许可|开源协议|licen[cs]e)/i.test(line)) {
      return { offset, length: line.length, level: headingLevel(line) };
    }
  }
  return null;
}

function hasJargonWithoutExplanation(content: string): boolean {
  const technicalTerms =
    /\b(?:Webpack|Babel|ESLint|TypeScript|Docker|Kubernetes|GraphQL|Redux|Vuex)\b/gi;
  const matches = proseOutsideFences(content).match(technicalTerms);
  if (!matches) return false;
  return matches.length >= 3;
}

function findOutsideFences(content: string, text: string): number {
  for (const { line, offset, isFence, inCode } of scanMarkdownLines(content)) {
    if (isFence || inCode) continue;
    const index = line.indexOf(text);
    if (index !== -1) return offset + index;
  }
  return -1;
}

function findFirstH2OutsideFences(content: string): number {
  for (const { line, offset, isFence, inCode } of scanMarkdownLines(content)) {
    if (!isFence && !inCode && line.startsWith('## ')) return offset;
  }
  return -1;
}

function findFirstH1OutsideFences(content: string): { line: string; offset: number } | null {
  for (const { line, offset, isFence, inCode } of scanMarkdownLines(content)) {
    if (!isFence && !inCode && /^#\s+.+$/.test(line)) return { line, offset };
  }
  return null;
}

function fitDescription(text: string): string {
  const chars = Array.from(text);
  if (chars.length <= MAX_DESC_LENGTH) return text;
  let cut = chars.slice(0, MAX_DESC_LENGTH).join('');
  // 英文尽量在单词边界截断，避免出现半个单词
  const lastSpace = cut.search(/\s\S*$/);
  if (lastSpace >= MIN_DESC_LENGTH) cut = cut.slice(0, lastSpace);
  return cut.trimEnd() + '...';
}

function stripOuterCodeFence(content: string): string {
  const match = content.trim().match(/^```(?:markdown|md)?\r?\n([\s\S]*?)\r?\n```$/);
  return match ? match[1] : content;
}

export async function generateReadme(context: ProjectContext): Promise<string> {
  const { systemPrompt, userPrompt } = buildPrompt(context);
  const raw = await generateDocs(systemPrompt, userPrompt);

  const isEn = (context.metadata.language || '').toLowerCase() === 'en';
  const t = (zh: string, en: string): string => (isEn ? en : zh);

  let content = stripOuterCodeFence(raw);
  const warnings: string[] = [];

  const isToolProject =
    /\bcli\b|\btool\b/.test((context.metadata.name || '').toLowerCase()) ||
    context.snippets.some((s) => s.path.includes('bin/') || s.path.includes('cli/'));

  const placeholderUrl = isToolProject
    ? 'https://via.placeholder.com/800x400?text=Demo+GIF+-+Replace+with+actual+recording'
    : 'https://via.placeholder.com/800x400?text=Project+Demo+-+Replace+with+actual+screenshot';

  const placeholderImg = isToolProject
    ? `![Demo GIF](${placeholderUrl})`
    : `![Project Demo](${placeholderUrl})`;

  // 1. Placeholder image check
  if (findOutsideFences(content, 'via.placeholder.com') === -1) {
    content =
      `${placeholderImg}\n${t('> 📝 提示：请替换为实际截图或 GIF 演示', '> 📝 Tip: replace with a real screenshot or GIF demo')}\n\n` +
      content;
  }

  // 2. Logo centering check
  if (!hasCenteredHeader(content)) {
    const title = findFirstH1OutsideFences(content);
    if (title) {
      const afterTitle = title.offset + title.line.length;
      content =
        content.substring(0, title.offset) +
        '<div align="center">\n\n' +
        title.line +
        '\n</div>\n' +
        content.substring(afterTitle);
    }
  }

  // 3. Badge count check (3-8 shields.io badges)
  const prose = proseOutsideFences(content);
  const badgeMatches = prose.match(/!\[.*?\]\(https:\/\/img\.shields\.io\/[^)]+\)/g);
  const badgeCount = badgeMatches ? badgeMatches.length : 0;
  if (badgeCount < MIN_BADGES) {
    const version = encodeURIComponent(context.metadata.version || '0.1.0');
    const license = encodeURIComponent(context.metadata.license || 'TBD');
    const badges: string[] = [];
    // 避免与已有徽章重复
    if (!/img\.shields\.io\/badge\/version-/i.test(prose)) {
      badges.push(`![Version](https://img.shields.io/badge/version-${version}-blue)`);
    }
    if (!/img\.shields\.io\/badge\/license-/i.test(prose)) {
      badges.push(`![License](https://img.shields.io/badge/license-${license}-green)`);
    }
    badges.push(getEcosystemBadge(context.metadata));
    const defaultBadges = `\n${badges.join('\n')}\n`;
    const divEnd = findOutsideFences(content, '</div>');
    if (divEnd !== -1) {
      // 插入到居中头部 div 内部，避免徽章落在居中区域之外
      content = content.substring(0, divEnd) + defaultBadges + content.substring(divEnd);
    } else {
      const pEnd = findOutsideFences(content, '</p>');
      if (pEnd !== -1) {
        content = content.substring(0, pEnd) + defaultBadges + content.substring(pEnd);
      } else {
        const firstH2 = findFirstH2OutsideFences(content);
        if (firstH2 !== -1) {
          content = content.substring(0, firstH2) + defaultBadges + content.substring(firstH2);
        } else {
          const lastNewline = content.lastIndexOf('\n');
          const insertAt = lastNewline !== -1 ? lastNewline : content.length;
          content = content.substring(0, insertAt) + defaultBadges + content.substring(insertAt);
        }
      }
    }
  }
  if (badgeCount > MAX_BADGES) {
    warnings.push(
      t(
        `徽章过多（${badgeCount} 个），建议精选 3-8 个最重要的`,
        `Too many badges (${badgeCount}). Keep only the 3-8 most important ones.`,
      ),
    );
  }

  function findFeatureHeading(content: string): { offset: number; level: number } | null {
    for (const { line, offset, isFence, inCode } of scanMarkdownLines(content)) {
      if (isFence || inCode) continue;
      if (
        /^#{2,3}\s*(?:功能特性|功能(?:列表|介绍)?|特性(?:列表)?|features?(?:\s+list)?|capabilities)(?:\s|$)/i.test(
          line,
        )
      ) {
        return { offset, level: headingLevel(line) };
      }
    }
    return null;
  }

  // 4. Feature list check (bolded or tabled)
  const featureHeading = findFeatureHeading(content);
  const featureScope = featureHeading
    ? nonCodeLines(sectionAfter(content, featureHeading.offset, featureHeading.level)).join('\n')
    : prose;
  const featureBoldCount = (featureScope.match(/^- \*\*[^*]+\*\*/gm) || []).length;
  const featureTableCount = featureScope
    .split('\n')
    .filter((line) => /^\s*\|.*\|\s*$/.test(line) && !/^\s*\|[\s:|-]+\|\s*$/.test(line)).length;
  if (featureBoldCount < 1 && featureTableCount < 1) {
    warnings.push(
      t(
        '功能特性：建议使用加粗列表（`- **特性名**：说明`）或表格格式',
        'Features: use a bold list (`- **Feature**: description`) or a table.',
      ),
    );
  }

  // 5. Installation code block check
  const installHeading = findInstallHeading(content);
  if (installHeading) {
    const section = sectionAfter(content, installHeading.offset, installHeading.level);
    if (!BASH_BLOCK.test(section)) {
      const pm = (context.metadata.packageManager || 'npm').toLowerCase();
      const installCmd = getInstallCommand(pm, isEn);
      const pos = installHeading.offset + installHeading.length;
      content =
        content.substring(0, pos) +
        `\n\n\`\`\`bash\n${installCmd}\n\`\`\`\n` +
        content.substring(pos);
    }
  } else if (!BASH_BLOCK.test(content)) {
    const pm = (context.metadata.packageManager || '').toLowerCase();
    if (pm) {
      // 已识别包管理器时补一个标准安装章节，而不是只提示
      const installCmd = getInstallCommand(pm, isEn);
      const heading = isEn ? '## Installation' : '## 安装';
      content = content.trimEnd() + `\n\n${heading}\n\n\`\`\`bash\n${installCmd}\n\`\`\`\n`;
    } else {
      warnings.push(
        t(
          '安装步骤：缺少可复制运行的命令代码块',
          'Installation: missing a copy-pasteable command block.',
        ),
      );
    }
  }

  // 6. License check
  const licenseHeading = findLicenseHeading(content);
  if (licenseHeading) {
    // 标题存在但内容为空时，用已识别的许可证（或占位符）补全
    const sectionBody = sectionAfter(content, licenseHeading.offset, licenseHeading.level).trim();
    if (!sectionBody) {
      const licenseName = context.metadata.license || (isEn ? 'TBD' : '待补充');
      const pos = licenseHeading.offset + licenseHeading.length;
      content = content.substring(0, pos) + `\n\n${licenseName}\n` + content.substring(pos);
    }
  } else {
    const licenseName = context.metadata.license || (isEn ? 'TBD' : '待补充');
    content += isEn ? `\n\n## License\n\n${licenseName}\n` : `\n\n## 许可证\n\n${licenseName}\n`;
  }

  // 7. Description length check (15-40 chars)
  const description = findDescription(content);
  if (description) {
    const desc = description.text;
    // 按码点计数与截断，避免把 emoji 等代理对截成半个字符
    const descChars = Array.from(desc);
    if (descChars.length > MAX_DESC_LENGTH) {
      const trimmed = fitDescription(desc);
      content =
        content.substring(0, description.start) +
        trimmed +
        content.substring(description.start + description.length);
    }
    if (descChars.length < MIN_DESC_LENGTH) {
      warnings.push(
        t(
          `项目简介过短（${descChars.length} 字），建议 15-40 字`,
          `Project description is too short (${descChars.length} chars). Aim for 15-40 characters.`,
        ),
      );
    }
  } else {
    const fallbackDescription = (context.metadata.description || '').trim();
    if (fallbackDescription) {
      const text = fitDescription(fallbackDescription);
      const existingHeading = findDescriptionHeading(content);
      if (existingHeading) {
        // 已存在空的简介标题：直接填充其下方，避免重复标题
        const pos = existingHeading.offset + existingHeading.length;
        content = content.substring(0, pos) + `\n\n${text}\n` + content.substring(pos);
      } else {
        const section = `${isEn ? '## Description' : '## 项目简介'}\n\n${text}\n\n`;
        const firstH2 = findFirstH2OutsideFences(content);
        content =
          firstH2 === -1
            ? content.trimEnd() + '\n\n' + section.trimEnd() + '\n'
            : content.substring(0, firstH2) + section + content.substring(firstH2);
      }
    } else {
      warnings.push(
        t(
          '项目简介：建议添加一句 15-40 字的简介',
          'Project description: add a 15-40 character one-liner.',
        ),
      );
    }
  }

  // 8. Total length check
  const markdownLines = scanMarkdownLines(content);
  const lines = markdownLines.length;
  if (lines > MAX_LINES) {
    warnings.push(
      t(
        `文档过长（${lines} 行），建议精简到 ${MAX_LINES} 行以内`,
        `Document is too long (${lines} lines). Trim it to ${MAX_LINES} lines.`,
      ),
    );
  } else if (lines > SMALL_PROJECT_LINES && context.snippets.length <= 10) {
    warnings.push(
      t(
        `文档偏长（${lines} 行），简单项目建议控制在 ${SMALL_PROJECT_LINES} 行以内`,
        `Document is long (${lines} lines). Simple projects should stay under ${SMALL_PROJECT_LINES} lines.`,
      ),
    );
  }

  // 9. FAQ at beginning check
  if (hasFaqAtBeginning(markdownLines)) {
    warnings.push(
      t(
        '常见问题（FAQ）不应放在文档开头，建议移至文档后半部分',
        'FAQ should not appear at the top. Move it to the latter half of the document.',
      ),
    );
  }

  // 10. Technical jargon check
  if (hasJargonWithoutExplanation(content)) {
    warnings.push(
      t(
        '检测到较多技术名词，建议增加通俗解释帮助新用户理解',
        'Many technical terms detected. Add plain-language explanations for newcomers.',
      ),
    );
  }

  if (warnings.length > 0) {
    const prefix = isEn ? '\n\n> ⚠️ Documentation quality notes:' : '\n\n> ⚠️ 文档生成提示：';
    content += prefix + '\n' + warnings.map((w) => `- ${w}`).join('\n');
  }

  const disclaimer = isEn ? README_WRITER_RULES.disclaimerEn : README_WRITER_RULES.disclaimer;
  const hasDisclaimer = /AI\s*辅助生成|generated with AI assistance/i.test(content);
  if (!hasDisclaimer) {
    content += '\n\n---\n\n' + disclaimer + '\n';
  }

  return normalizeDocWeaverBlocks(ensureDocWeaverBlocks(content));
}
