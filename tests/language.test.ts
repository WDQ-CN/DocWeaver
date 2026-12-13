import { detectReadmeLanguage } from '../src/utils/language';

describe('detectReadmeLanguage', () => {
  it('should detect Chinese documents', () => {
    expect(detectReadmeLanguage('# 项目\n\n这是一个中文项目介绍，包含安装与使用说明。')).toBe('zh');
  });

  it('should detect English documents', () => {
    expect(
      detectReadmeLanguage('# Project\n\nA small tool that generates documentation for codebases.'),
    ).toBe('en');
  });

  it('should default to Chinese for empty content', () => {
    expect(detectReadmeLanguage('   ')).toBe('zh');
  });

  it('should treat mostly-English content with tiny Chinese snippets as English', () => {
    const content = '# Tool\n\n' + 'This project generates documentation. '.repeat(50) + '中文';
    expect(detectReadmeLanguage(content)).toBe('en');
  });

  it('should ignore English-heavy code fences when detecting Chinese prose', () => {
    const content =
      '# 数据工具\n\n这是一个用于数据分析的中文项目，提供可视化与报表能力。\n\n' +
      '```ts\n' +
      'const englishVariableName = "this is a long english code sample";\n'.repeat(80) +
      '```';
    expect(detectReadmeLanguage(content)).toBe('zh');
  });

  it('should fall back to raw content when the document is all code', () => {
    const content = '```ts\n' + 'export const value = "english";\n'.repeat(50) + '```';
    expect(detectReadmeLanguage(content)).toBe('en');
  });
});
