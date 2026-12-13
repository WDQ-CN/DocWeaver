import crypto from 'crypto';
import { scanMarkdownLines } from '../utils/markdown';
import type { MarkdownLine } from '../utils/markdown';

const BLOCK_START = /^[ \t]*<!--\s*DOCWEAVER_BLOCK_START:([^>]+?)\s*-->/m;
const AUTO_GENERATED = /^[ \t]*<!--\s*DOCWEAVER-AUTO-GENERATED:([^>]+?)\s*-->/m;
const FINGERPRINT = /^[ \t]*<!--\s*DOCWEAVER-FINGERPRINT:([^>\s]+)\s*-->/m;
const BLOCK_END = /^[ \t]*<!--\s*DOCWEAVER-END\s*-->/m;

export function computeBlockFingerprint(content: string): string {
  return crypto.createHash('sha1').update(content).digest('hex').substring(0, 12);
}

export function hasDocWeaverBlocks(content: string): boolean {
  return scanMarkdownLines(content).some(
    ({ line, isFence, inCode }) => !isFence && !inCode && BLOCK_START.test(line),
  );
}

/**
 * 规范化已有区块：补齐缺失的 AUTO/FINGERPRINT 头并统一命名。
 * 用于首次生成，确保后续 update 能识别用户对自动区块的修改。
 */
export function normalizeDocWeaverBlocks(content: string): string {
  return hasDocWeaverBlocks(content) ? mergeUpdate(content, content) : content;
}

function findFirstBlockOffset(content: string): number {
  for (const { line, offset, isFence, inCode } of scanMarkdownLines(content)) {
    if (isFence || inCode) continue;
    if (BLOCK_START.test(line)) return offset + line.indexOf('<!--');
  }
  return -1;
}

const H2_HEADING = /^##\s+(.+?)(?:\s+#+)?\s*$/;

function buildAutoBlock(name: string, body: string): string {
  const fingerprint = computeBlockFingerprint(body);
  return (
    `<!-- DOCWEAVER_BLOCK_START:${name} -->\n` +
    `<!-- DOCWEAVER-AUTO-GENERATED:${name} -->\n` +
    `<!-- DOCWEAVER-FINGERPRINT:${fingerprint} -->\n` +
    `${body}\n` +
    '<!-- DOCWEAVER-END -->'
  );
}

const SECTION_ALIASES: Array<[RegExp, string]> = [
  [/许可|开源协议|licen[cs]e/i, 'license'],
  [/架构|architecture/i, 'architecture'],
  [/安装|快速开始|getting[- ]?started|quick[- ]?start|installation|install/i, 'quick-start'],
  [/技术栈|技术选型|tech[- ]?stack/i, 'tech-stack'],
  [/功能|特性|feature/i, 'features'],
  [/使用|用法|usage|example/i, 'usage'],
  [/配置|config/i, 'configuration'],
  [/贡献|contribut/i, 'contributing'],
  [/常见问题|faq|q&a/i, 'faq'],
  [/截图|界面|screenshot|demo/i, 'screenshots'],
  [/更新日志|changelog/i, 'changelog'],
  [/致谢|鸣谢|acknowledg/i, 'acknowledgments'],
  [/赞助|sponsor/i, 'sponsors'],
  [/路线图|roadmap/i, 'roadmap'],
  [/简介|介绍|overview|introduction|project-intro|about/i, 'intro'],
];

function normalizeBlockName(name: string): string {
  const trimmed = name.trim();
  // 保留 sectionName 生成的 -2/-3 去重后缀，避免同名章节在合并时被折叠
  const suffix = trimmed.match(/^(.*)-(\d+)$/);
  const base = suffix ? suffix[1] : trimmed;
  const normalized =
    SECTION_ALIASES.find(([pattern]) => pattern.test(base))?.[1] ||
    base
      .toLowerCase()
      .replace(/[^\p{L}\p{N}-]+/gu, '-')
      .replace(/^-+|-+$/g, '') ||
    'section';
  return suffix ? `${normalized}-${suffix[2]}` : normalized;
}

function sectionName(heading: string, used: Map<string, number>): string {
  const base = normalizeBlockName(heading);
  const count = (used.get(base) ?? 0) + 1;
  used.set(base, count);
  return count === 1 ? base : `${base}-${count}`;
}

function splitSections(content: string): Array<{ name: string; body: string }> {
  const sections: Array<{ name: string; body: string }> = [];
  const usedNames = new Map<string, number>();
  let currentName = 'header';
  let currentLines: string[] = [];

  const flush = (): void => {
    const body = currentLines.join('\n').replace(/^\n+|\n+$/g, '');
    if (body) {
      if (!usedNames.has(currentName)) usedNames.set(currentName, 1);
      sections.push({ name: currentName, body });
    }
    currentLines = [];
  };

  for (const { line, isFence, inCode } of scanMarkdownLines(content)) {
    if (isFence || inCode) {
      currentLines.push(line);
      continue;
    }

    const heading = line.match(H2_HEADING);
    if (heading) {
      flush();
      currentName = sectionName(heading[1], usedNames);
      currentLines.push(line);
    } else {
      currentLines.push(line);
    }
  }
  flush();

  return sections;
}

/**
 * 生成结果缺少区块标记时按二级标题切分并补全标记与指纹，
 * 保证后续 update 能识别为自动生成文档并执行增量合并。
 */
export function ensureDocWeaverBlocks(content: string): string {
  const eol = detectEol(content);
  const text = content.replace(/\r\n?/g, '\n');

  if (!hasDocWeaverBlocks(text)) {
    const sections = splitSections(text);
    if (sections.length === 0) return content;
    return applyEol(
      sections.map((section) => buildAutoBlock(section.name, section.body)).join('\n\n') + '\n',
      eol,
    );
  }

  // 已有区块时，把首个区块之前的标题/徽章区也包成 header 区块，使人工修改同样受指纹保护
  const firstBlock = findFirstBlockOffset(text);
  if (firstBlock > 0) {
    const header = text.slice(0, firstBlock).trim();
    if (header) {
      return applyEol(buildAutoBlock('header', header) + '\n\n' + text.slice(firstBlock), eol);
    }
  }

  return content;
}

interface BlockInfo {
  hasAutoMarker: boolean;
  fingerprint: string | null;
  body: string;
  legacyBody: string;
}

function isMarkerLine(line: string): boolean {
  return (
    BLOCK_START.test(line) ||
    AUTO_GENERATED.test(line) ||
    FINGERPRINT.test(line) ||
    BLOCK_END.test(line)
  );
}

// 代码围栏内可能出现标记示例，不能当作区块边界或从正文中剥离
function extractBlockBody(block: string): string {
  return scanMarkdownLines(block)
    .filter(({ line, isFence, inCode }) => isFence || inCode || !isMarkerLine(line))
    .map(({ line }) => line)
    .join('\n');
}

function extractLegacyBlockBody(block: string): string {
  return block
    .split('\n')
    .filter((line) => !isMarkerLine(line))
    .join('\n');
}

function extractBlockInfo(block: string): BlockInfo {
  const fpMatch = block.match(FINGERPRINT);
  const hasAutoMarker = AUTO_GENERATED.test(block);

  // 不含代码围栏时两种正文一致，避免重复扫描（尤其是大量未闭合区块）
  if (!block.includes('```') && !block.includes('~~~')) {
    const body = extractLegacyBlockBody(block);
    return {
      hasAutoMarker,
      fingerprint: fpMatch ? fpMatch[1] : null,
      body,
      legacyBody: body,
    };
  }

  return {
    hasAutoMarker,
    fingerprint: fpMatch ? fpMatch[1] : null,
    body: extractBlockBody(block),
    legacyBody: extractLegacyBlockBody(block),
  };
}

function isUserEdited(info: BlockInfo): boolean {
  return (
    info.hasAutoMarker &&
    info.fingerprint !== null &&
    !fingerprintMatches(info.fingerprint, info.body) &&
    !fingerprintMatches(info.fingerprint, info.legacyBody)
  );
}

function fingerprintMatches(stored: string, body: string): boolean {
  if (stored === computeBlockFingerprint(body)) return true;
  // 兼容旧版本在 CRLF 文档上按含 \r 的正文计算的指纹
  return stored === computeBlockFingerprint(body.replace(/\n/g, '\r\n'));
}

function detectEol(content: string): '\r\n' | '\n' {
  const crlf = (content.match(/\r\n/g) ?? []).length;
  const total = (content.match(/\n/g) ?? []).length;
  return crlf > 0 && crlf * 2 >= total ? '\r\n' : '\n';
}

function applyEol(content: string, eol: '\r\n' | '\n'): string {
  return eol === '\r\n' ? content.replace(/\n/g, '\r\n') : content;
}

export function alignLineEndings(content: string, reference: string): string {
  const normalized = content.replace(/\r\n?/g, '\n');
  return applyEol(normalized, detectEol(reference));
}

function stripDocWeaverBlocks(content: string): string[] {
  const lines = content.split('\n');
  const flags = scanMarkdownLines(content);
  const endAfter = buildEndLookup(lines, flags);
  const removed = new Array<boolean>(lines.length).fill(false);

  for (let i = 0; i < lines.length; i++) {
    if (!isRealMarker(flags[i], lines[i], BLOCK_START)) continue;
    const end = findBlockEnd(endAfter, i, lines.length);
    // 未闭合的区块不删除，避免吞掉其后的手写章节
    const closed = end > 0 && isRealMarker(flags[end - 1], lines[end - 1], BLOCK_END);
    if (!closed) continue;
    for (let k = i; k < end; k++) removed[k] = true;
    i = end - 1;
  }

  return lines.filter((_, index) => !removed[index]);
}

function extractManualChapters(content: string): string[] {
  const chapters: string[] = [];
  const cleaned = stripDocWeaverBlocks(content).join('\n');
  let collecting = false;
  let currentChapter: string[] = [];

  const flush = (): void => {
    if (currentChapter.some((line) => line.trim())) {
      chapters.push(currentChapter.join('\n'));
    }
  };

  for (const { line, isFence, inCode } of scanMarkdownLines(cleaned)) {
    if (isFence || inCode) {
      if (collecting) currentChapter.push(line);
      continue;
    }

    if (/^##\s+\S/.test(line)) {
      // 区块之外的任意手写二级章节都需要保留（不限于固定白名单）
      flush();
      currentChapter = [line];
      collecting = true;
    } else if (collecting) {
      if (/^#\s+\S/.test(line)) {
        flush();
        currentChapter = [];
        collecting = false;
      } else {
        currentChapter.push(line);
      }
    }
  }
  flush();

  return chapters;
}

function isRealMarker(
  flags: Pick<MarkdownLine, 'isFence' | 'inCode'> | undefined,
  line: string,
  pattern: RegExp,
): boolean {
  return Boolean(flags && !flags.isFence && !flags.inCode && pattern.test(line));
}

// 预计算每行之后最近的合法 END 行，避免未闭合区块导致的 O(n²) 反复扫描
function buildEndLookup(
  lines: string[],
  flags: Array<Pick<MarkdownLine, 'isFence' | 'inCode'>>,
): number[] {
  const endAfter = new Array<number>(lines.length).fill(-1);
  let next = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (isRealMarker(flags[i], lines[i], BLOCK_END)) next = i;
    endAfter[i] = next;
  }
  return endAfter;
}

function findBlockEnd(endAfter: number[], startIdx: number, total: number): number {
  const found = endAfter[startIdx] ?? -1;
  return found === -1 ? total : found + 1;
}

function extractBlock(
  lines: string[],
  startIdx: number,
  endAfter: number[],
): { content: string; endIdx: number } {
  const endIdx = findBlockEnd(endAfter, startIdx, lines.length);
  return { content: lines.slice(startIdx, endIdx).join('\n'), endIdx };
}

export function mergeUpdate(oldContent: string, newContent: string): string {
  const eol = detectEol(oldContent);
  const oldText = oldContent.replace(/\r\n?/g, '\n');
  const newText = newContent.replace(/\r\n?/g, '\n');
  const manualChapters = extractManualChapters(oldText);

  // 索引旧内容中的所有块，按名称索引
  const oldBlocks = new Map<string, { raw: string; info: BlockInfo }>();
  const oldLines = oldText.split('\n');
  const oldFlags = scanMarkdownLines(oldText);
  const oldEnd = buildEndLookup(oldLines, oldFlags);
  let i = 0;
  while (i < oldLines.length) {
    const startMatch = isRealMarker(oldFlags[i], oldLines[i], BLOCK_START)
      ? oldLines[i].match(BLOCK_START)
      : null;
    if (startMatch) {
      const name = normalizeBlockName(startMatch[1]);
      const blockStart = i;
      i = findBlockEnd(oldEnd, i, oldLines.length);
      const raw = oldLines.slice(blockStart, i).join('\n');
      oldBlocks.set(name, { raw, info: extractBlockInfo(raw) });
    } else {
      i++;
    }
  }

  // 以新内容为骨架构建结果，选择性保留旧块
  const result: string[] = [];
  const seenBlockNames = new Set<string>();
  const newLines = newText.split('\n');
  const newFlags = scanMarkdownLines(newText);
  const newEnd = buildEndLookup(newLines, newFlags);
  let j = 0;

  while (j < newLines.length) {
    const blockMatch = isRealMarker(newFlags[j], newLines[j], BLOCK_START)
      ? newLines[j].match(BLOCK_START)
      : null;
    if (blockMatch) {
      let name = normalizeBlockName(blockMatch[1]);
      if (seenBlockNames.has(name)) {
        // 新内容里出现重复区块名时重新编号，避免后续更新把两块混为一谈
        let suffix = 2;
        while (seenBlockNames.has(`${name}-${suffix}`)) suffix++;
        name = `${name}-${suffix}`;
      }
      seenBlockNames.add(name);
      const newBlock = extractBlock(newLines, j, newEnd);
      j = newBlock.endIdx;

      const oldBlock = oldBlocks.get(name);
      let preserved = false;

      if (oldBlock) {
        const info = oldBlock.info;
        // 无自动标记 = 人工区块；指纹不匹配 = 用户在自动区块内做过修改
        if (!info.hasAutoMarker) {
          preserved = true;
        } else if (isUserEdited(info)) {
          console.warn(`⚠️ 自动区块「${name}」检测到人工修改，已保留原内容`);
          preserved = true;
        }
      }

      if (preserved && oldBlock) {
        result.push(oldBlock.raw);
        continue;
      }

      const newBody = extractBlockBody(newBlock.content);
      // 统一重建头部，避免遗留重复或乱序的 AUTO/FINGERPRINT 标记
      result.push(buildAutoBlock(name, newBody));
    } else {
      result.push(newLines[j]);
      j++;
    }
  }

  let merged = result.join('\n');

  // 新内容中已不存在的旧块：人工区块或人工修改过的自动区块仍需保留
  for (const [name, block] of oldBlocks) {
    if (seenBlockNames.has(name)) continue;
    const userEdited = isUserEdited(block.info);
    if (!block.info.hasAutoMarker || userEdited) {
      if (userEdited) {
        console.warn(`⚠️ 自动区块「${name}」在新内容中缺失，检测到人工修改，已保留原内容`);
      }
      merged += '\n\n' + block.raw;
    }
  }

  for (const chapter of manualChapters) {
    const headerMatch = (chapter.split('\n')[0] ?? '').match(H2_HEADING);
    if (headerMatch) {
      const headingRegex = new RegExp(
        `^##\\s+${headerMatch[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
        'mi',
      );
      if (!headingRegex.test(merged)) {
        merged += '\n\n' + chapter;
      }
    }
  }

  return applyEol(merged, eol);
}
