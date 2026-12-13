import { nonCodeLines } from './markdown';

const CJK = /[\u4e00-\u9fff]/g;
const LATIN = /[A-Za-z]/g;

export function detectReadmeLanguage(content: string): 'zh' | 'en' {
  if (!content.trim()) return 'zh';

  // 代码块通常是英文标识符，统计语言时排除，避免淹没中文正文
  const prose = nonCodeLines(content).join('\n').slice(0, 4000);
  const sample = prose.trim() ? prose : content.slice(0, 4000);
  const cjkCount = sample.match(CJK)?.length ?? 0;
  const latinCount = sample.match(LATIN)?.length ?? 0;

  if (cjkCount === 0) return 'en';
  return cjkCount * 20 >= latinCount ? 'zh' : 'en';
}
