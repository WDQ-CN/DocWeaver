export interface MarkdownLine {
  line: string;
  offset: number;
  isFence: boolean;
  inCode: boolean;
}

const FENCE = /^([ \t]*)(`{3,}|~{3,})(.*)$/;

export function scanMarkdownLines(content: string): MarkdownLine[] {
  const result: MarkdownLine[] = [];
  let offset = 0;
  let inFence = false;
  let fenceChar = '';
  let fenceLength = 0;

  for (const line of content.split('\n')) {
    const fence = line.match(FENCE);
    let isFence = false;

    if (fence) {
      const marker = fence[2];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLength = marker.length;
        isFence = true;
      } else if (
        // 闭合围栏须使用相同字符、长度不短于开启围栏，且不能带 info string
        marker[0] === fenceChar &&
        marker.length >= fenceLength &&
        fence[3].trim() === ''
      ) {
        inFence = false;
        isFence = true;
      }
    }

    result.push({ line, offset, isFence, inCode: inFence && !isFence });
    offset += line.length + 1;
  }

  return result;
}

/** 返回代码围栏之外的行（不含围栏标记本身），用于正文分析与语言识别。 */
export function nonCodeLines(content: string): string[] {
  return scanMarkdownLines(content)
    .filter(({ isFence, inCode }) => !isFence && !inCode)
    .map(({ line }) => line);
}
