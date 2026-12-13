import { TOKEN } from '../config';

const { ENGLISH_CHAR_WEIGHT, CHINESE_CHAR_WEIGHT, OTHER_CHAR_WEIGHT } = TOKEN;

function isChineseCodePoint(code: number): boolean {
  return (
    (code >= 0x4e00 && code <= 0x9fff) || // CJK 基本区
    (code >= 0x3400 && code <= 0x4dbf) || // CJK 扩展 A
    (code >= 0x20000 && code <= 0x2a6df) || // CJK 扩展 B
    (code >= 0x2a700 && code <= 0x2ebef) || // CJK 扩展 C–F
    (code >= 0x30000 && code <= 0x323af) || // CJK 扩展 G–H
    (code >= 0xf900 && code <= 0xfad9) || // CJK 兼容汉字
    (code >= 0xff01 && code <= 0xff5e) // 全角字符
  );
}

function isAsciiLetter(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

export function estimateTokens(text: string): number {
  let tokens = 0;

  // 按 UTF-16 下标遍历，避免 for...of 为每个字符分配临时字符串；
  // 代理对按一个码点计算，保证扩展区汉字的权重不被拆成两半。
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    let codePoint = code;

    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        codePoint = (code - 0xd800) * 0x400 + (low - 0xdc00) + 0x10000;
        i++;
      }
    }

    if (isChineseCodePoint(codePoint)) {
      tokens += CHINESE_CHAR_WEIGHT;
    } else if (isAsciiLetter(codePoint)) {
      tokens += ENGLISH_CHAR_WEIGHT;
    } else {
      tokens += OTHER_CHAR_WEIGHT;
    }
  }

  return Math.round(tokens);
}
