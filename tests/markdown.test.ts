import { scanMarkdownLines, nonCodeLines } from '../src/utils/markdown';

describe('scanMarkdownLines', () => {
  it('should mark fence delimiters and code body lines', () => {
    const lines = scanMarkdownLines('a\n```js\n## x\n```\nb');

    expect(lines.map((l) => l.line)).toEqual(['a', '```js', '## x', '```', 'b']);
    expect(lines[0]).toMatchObject({ isFence: false, inCode: false, offset: 0 });
    expect(lines[1]).toMatchObject({ isFence: true, inCode: false, offset: 2 });
    expect(lines[2]).toMatchObject({ isFence: false, inCode: true });
    expect(lines[3]).toMatchObject({ isFence: true, inCode: false });
    expect(lines[4]).toMatchObject({ isFence: false, inCode: false });
  });

  it('should handle tilde fences and different markers', () => {
    const lines = scanMarkdownLines('~~~\n```\nbody\n~~~\nafter');

    expect(lines[1]).toMatchObject({ isFence: false, inCode: true });
    expect(lines[2]).toMatchObject({ isFence: false, inCode: true });
    expect(lines[4]).toMatchObject({ isFence: false, inCode: false });
  });

  it('should require a closing fence at least as long as the opening fence', () => {
    const lines = scanMarkdownLines('````md\n```js\nbody\n```\n````\nafter');

    expect(lines[1]).toMatchObject({ isFence: false, inCode: true });
    expect(lines[3]).toMatchObject({ isFence: false, inCode: true });
    expect(lines[4]).toMatchObject({ isFence: true, inCode: false });
    expect(lines[5]).toMatchObject({ isFence: false, inCode: false });
  });

  it('should not close a fence on a line with an info string', () => {
    const lines = scanMarkdownLines('```\n```js\nbody\n```\nafter');

    expect(lines[1]).toMatchObject({ isFence: false, inCode: true });
    expect(lines[3]).toMatchObject({ isFence: true, inCode: false });
  });

  it('should return only non-code lines', () => {
    expect(nonCodeLines('a\n```ts\nconst x = 1;\n```\nc')).toEqual(['a', 'c']);
  });
});
