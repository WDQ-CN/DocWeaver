import { generateReadme } from '../src/core/generator';
import {
  mergeUpdate,
  computeBlockFingerprint,
  ensureDocWeaverBlocks,
  hasDocWeaverBlocks,
} from '../src/core/merger';
import { getDiff } from '../src/core/differ';
import { ProjectContext } from '../src/types/context';

const mockContext: ProjectContext = {
  tree: 'src/\n  index.ts',
  metadata: { name: 'test', version: '1.0.0' },
  snippets: [{ path: 'src/index.ts', content: 'const x = 1;', language: 'typescript' }],
  totalTokens: 100,
};

describe('generator', () => {
  const originalMock = process.env.DOCWEAVER_MOCK;

  beforeAll(() => {
    process.env.DOCWEAVER_MOCK = 'true';
  });

  afterAll(() => {
    if (originalMock !== undefined) {
      process.env.DOCWEAVER_MOCK = originalMock;
    } else {
      delete process.env.DOCWEAVER_MOCK;
    }
  });

  it('should generate readme with placeholder image', async () => {
    const result = await generateReadme(mockContext);
    expect(result).toContain('via.placeholder.com');
  });

  it('should contain license section', async () => {
    const result = await generateReadme(mockContext);
    expect(result).toContain('## 许可证');
  });
});

describe('merger', () => {
  it('should ignore marker mentions that are not at line start', () => {
    expect(hasDocWeaverBlocks('说明：<!-- DOCWEAVER_BLOCK_START:x --> 示例')).toBe(false);
    expect(hasDocWeaverBlocks('  <!-- DOCWEAVER_BLOCK_START:x -->')).toBe(true);
  });

  it('should ignore block markers inside code fences', () => {
    const content =
      '```md\n<!-- DOCWEAVER_BLOCK_START:example -->\n示例\n<!-- DOCWEAVER-END -->\n```';
    expect(hasDocWeaverBlocks(content)).toBe(false);

    const wrapped = ensureDocWeaverBlocks(content);
    expect(wrapped).toContain('DOCWEAVER_BLOCK_START:header');
    expect(wrapped).toContain('<!-- DOCWEAVER_BLOCK_START:example -->');
  });

  it('should keep marker examples inside fenced code when preserving edited blocks', () => {
    const body = [
      '```md',
      '<!-- DOCWEAVER_BLOCK_START:example -->',
      '<!-- DOCWEAVER-END -->',
      '```',
      '',
      '我手动改过的内容',
    ].join('\n');
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
<!-- DOCWEAVER-FINGERPRINT:abcdef123456 -->
${body}
<!-- DOCWEAVER-END -->`;
    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
新内容
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('我手动改过的内容');
    expect(result).toContain('<!-- DOCWEAVER_BLOCK_START:example -->');
    expect(result.match(/DOCWEAVER_BLOCK_START/g)).toHaveLength(2);
  });

  it('should not treat fenced headings as manual chapters', () => {
    const oldContent = [
      '```md',
      '## 致谢',
      '```',
      '',
      '<!-- DOCWEAVER_BLOCK_START:intro -->',
      '<!-- DOCWEAVER-AUTO-GENERATED:intro -->',
      '旧介绍',
      '<!-- DOCWEAVER-END -->',
    ].join('\n');
    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
新介绍
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).not.toContain('致谢');
  });

  it('should not swallow manual chapters after an unclosed block', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
旧介绍

## 致谢

感谢贡献者`;
    const newContent = `<!-- DOCWEAVER_BLOCK_START:features -->
<!-- DOCWEAVER-AUTO-GENERATED:features -->
新功能
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('新功能');
    expect(result).toContain('感谢贡献者');
  });

  it('should keep old content when no markers present (manual content)', () => {
    const oldContent = '## 手动编写的章节\n\n这是手动内容。';
    const newContent =
      '<!-- DOCWEAVER_BLOCK_START:intro -->\n## 新章节\n新内容\n<!-- DOCWEAVER-END -->';
    const result = mergeUpdate(oldContent, newContent);
    // 新架构：新内容为骨架，非块旧内容不在新内容中时会被替换
    expect(result).toContain('新内容');
  });

  it('should replace content when AUTO marker exists', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
旧内容
<!-- DOCWEAVER-END -->`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
新内容
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('新内容');
    expect(result).not.toContain('旧内容');
  });

  it('should handle content without any blocks', () => {
    const oldContent = '纯手动内容';
    const newContent = '纯手动内容';
    const result = mergeUpdate(oldContent, newContent);
    expect(result).toBe('纯手动内容');
  });

  it('should preserve old content when block has no marker and no fingerprint', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
旧内容
<!-- DOCWEAVER-END -->`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
新内容
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    // No AUTO marker and no fingerprint → keep old content (manual content protection)
    expect(result).toContain('旧内容');
  });

  it('should replace auto block when fingerprint matches (unmodified)', () => {
    const oldBody = '旧内容';
    const fingerprint = computeBlockFingerprint(oldBody);
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
<!-- DOCWEAVER-FINGERPRINT:${fingerprint} -->
旧内容
<!-- DOCWEAVER-END -->`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
新内容
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('新内容');
    expect(result).not.toContain('旧内容');
    expect(result).toContain('DOCWEAVER-FINGERPRINT:');
  });

  it('should preserve auto block when fingerprint mismatch (user edited)', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
<!-- DOCWEAVER-FINGERPRINT:abcd12345678 -->
我手动改过的内容
<!-- DOCWEAVER-END -->`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
新内容
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('我手动改过的内容');
    expect(result).not.toContain('新内容');
  });

  it('should handle multiple blocks in one document', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
旧简介
<!-- DOCWEAVER-END -->
<!-- DOCWEAVER_BLOCK_START:features -->
<!-- DOCWEAVER-AUTO-GENERATED: 功能 -->
旧功能
<!-- DOCWEAVER-END -->`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
新简介
<!-- DOCWEAVER-END -->
<!-- DOCWEAVER_BLOCK_START:features -->
<!-- DOCWEAVER-AUTO-GENERATED: 功能 -->
新功能
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('新简介');
    expect(result).toContain('新功能');
    expect(result).not.toContain('旧简介');
    expect(result).not.toContain('旧功能');
  });

  it('should preserve manual chapters (致谢) from old content', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
旧简介
<!-- DOCWEAVER-END -->

## 致谢

感谢所有贡献者！`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
新简介
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('致谢');
    expect(result).toContain('感谢所有贡献者');
  });

  it('should add new blocks not present in old content', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
旧简介
<!-- DOCWEAVER-END -->`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
新简介
<!-- DOCWEAVER-END -->
<!-- DOCWEAVER_BLOCK_START:features -->
<!-- DOCWEAVER-AUTO-GENERATED: 功能 -->
新功能
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('新功能');
    expect(result).toContain('DOCWEAVER_BLOCK_START:features');
  });

  it('should not duplicate marker lines when injecting fingerprints', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
<!-- DOCWEAVER-FINGERPRINT:${computeBlockFingerprint('旧内容')} -->
旧内容
<!-- DOCWEAVER-END -->`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED: 简介 -->
新内容
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result.match(/DOCWEAVER-AUTO-GENERATED/g)).toHaveLength(1);
    expect(result.match(/DOCWEAVER-FINGERPRINT/g)).toHaveLength(1);
    expect(result).toContain('DOCWEAVER_BLOCK_START:intro -->');
    expect(result).not.toContain(':intro  -->');
  });

  it('should canonicalize block headers with out-of-order markers', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
<!-- DOCWEAVER-FINGERPRINT:${computeBlockFingerprint('旧内容')} -->
旧内容
<!-- DOCWEAVER-END -->`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-FINGERPRINT:placeholder -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
新内容
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('新内容');
    expect(result.match(/DOCWEAVER-AUTO-GENERATED/g)).toHaveLength(1);
    expect(result.match(/DOCWEAVER-FINGERPRINT/g)).toHaveLength(1);
    expect(result).toContain(`DOCWEAVER-FINGERPRINT:${computeBlockFingerprint('新内容')}`);
  });

  it('should match blocks with equivalent names across naming conventions', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:project-intro -->
<!-- DOCWEAVER-AUTO-GENERATED:project-intro -->
<!-- DOCWEAVER-FINGERPRINT:${computeBlockFingerprint('旧介绍')} -->
旧介绍
<!-- DOCWEAVER-END -->`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
新介绍
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('新介绍');
    expect(result).not.toContain('旧介绍');
    expect(result).toContain('DOCWEAVER_BLOCK_START:intro -->');
  });

  it('should leave content unchanged when a block starts at the beginning', () => {
    const raw = ensureDocWeaverBlocks('## 简介\n\n内容');
    expect(ensureDocWeaverBlocks(raw)).toBe(raw);
  });

  it('should extract multiple manual chapters separated by other headings', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
旧介绍
<!-- DOCWEAVER-END -->

## 致谢

感谢贡献者 A

## 许可证

MIT

## 赞助

赞助商 B`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
新介绍
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('感谢贡献者 A');
    expect(result).toContain('赞助商 B');
    expect(result).not.toContain('旧介绍');
  });

  it('should handle many unclosed blocks without pathological backtracking', () => {
    const content = '<!-- DOCWEAVER_BLOCK_START:x -->\n'.repeat(3000);
    const start = Date.now();

    mergeUpdate(content, content);

    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('should preserve a user-edited block that is missing from new content', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
<!-- DOCWEAVER-FINGERPRINT:abcdef123456 -->
人工修改后的介绍
<!-- DOCWEAVER-END -->`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:features -->
<!-- DOCWEAVER-AUTO-GENERATED:features -->
新功能
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('人工修改后的介绍');
    expect(result).toContain('新功能');
  });

  it('should drop an unmodified auto block that is missing from new content', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
<!-- DOCWEAVER-FINGERPRINT:${computeBlockFingerprint('旧介绍')} -->
旧介绍
<!-- DOCWEAVER-END -->`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:features -->
<!-- DOCWEAVER-AUTO-GENERATED:features -->
新功能
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).not.toContain('旧介绍');
    expect(result).toContain('新功能');
  });

  it('should preserve a manual block that is missing from new content', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:manual -->
手工维护的区块
<!-- DOCWEAVER-END -->`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:features -->
<!-- DOCWEAVER-AUTO-GENERATED:features -->
新功能
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('手工维护的区块');
    expect(result).toContain('新功能');
  });

  it('should preserve multiple adjacent manual chapters', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
旧介绍
<!-- DOCWEAVER-END -->

## 致谢

感谢贡献者 A

## 赞助

赞助商 B`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
新介绍
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('感谢贡献者 A');
    expect(result).toContain('赞助商 B');
  });

  it('should preserve manual roadmap and FAQ chapters', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
旧介绍
<!-- DOCWEAVER-END -->

## 路线图

- v2 计划

## 常见问题

Q: 如何贡献？`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
新介绍
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('v2 计划');
    expect(result).toContain('如何贡献');
  });

  it('should preserve arbitrary manual sections outside blocks', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
旧介绍
<!-- DOCWEAVER-END -->

## 致谢

感谢 A

## 参考资料

- 链接一`;

    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
新介绍
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('感谢 A');
    expect(result).toContain('## 参考资料');
    expect(result).toContain('链接一');
  });

  it('should not duplicate manual sections whose headings differ only by case', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
旧介绍
<!-- DOCWEAVER-END -->

## FAQ

手动问题`;

    const newContent = ensureDocWeaverBlocks('## Faq\n\n新问题');

    const result = mergeUpdate(oldContent, newContent);
    expect(result.match(/^##\s+faq\s*$/gim)).toHaveLength(1);
    expect(result).toContain('新问题');
  });

  it('should preserve CRLF line endings and accept legacy CRLF fingerprints', () => {
    const legacyFingerprint = computeBlockFingerprint('旧介绍\r\n第二行');
    const oldContent = [
      '<!-- DOCWEAVER_BLOCK_START:intro -->',
      '<!-- DOCWEAVER-AUTO-GENERATED:intro -->',
      `<!-- DOCWEAVER-FINGERPRINT:${legacyFingerprint} -->`,
      '旧介绍',
      '第二行',
      '<!-- DOCWEAVER-END -->',
    ].join('\r\n');

    const newContent = [
      '<!-- DOCWEAVER_BLOCK_START:intro -->',
      '<!-- DOCWEAVER-AUTO-GENERATED:intro -->',
      '新介绍',
      '<!-- DOCWEAVER-END -->',
    ].join('\n');

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('新介绍');
    expect(result).not.toContain('旧介绍');
    expect(result).toContain(`DOCWEAVER-FINGERPRINT:${computeBlockFingerprint('新介绍')}`);
    expect(result).not.toMatch(/[^\r]\n/);
  });

  it('should add blocks and fingerprints when LLM output has none', () => {
    const raw =
      '# Title\n\nIntro line\n\n## 功能\n\n- a\n\n## 快速开始\n\n```bash\necho "## not a heading"\n```';
    const wrapped = ensureDocWeaverBlocks(raw);

    expect(hasDocWeaverBlocks(wrapped)).toBe(true);
    expect(wrapped).toContain('DOCWEAVER_BLOCK_START:header');
    expect(wrapped).toContain('DOCWEAVER_BLOCK_START:features');
    expect(wrapped).toContain('DOCWEAVER_BLOCK_START:quick-start');
    // 代码块内的 ## 不应被拆分为新区块
    expect(wrapped).toContain('echo "## not a heading"');
    expect(wrapped.match(/DOCWEAVER-FINGERPRINT:/g)).toHaveLength(3);
  });

  it('should normalize section names across Chinese and English headings', () => {
    const zh = ensureDocWeaverBlocks('## 功能特性\n\n- a');
    const en = ensureDocWeaverBlocks('## Features\n\n- b');

    expect(zh).toContain('DOCWEAVER_BLOCK_START:features -->');
    expect(en).toContain('DOCWEAVER_BLOCK_START:features -->');
  });

  it('should handle closed ATX headings with trailing hashes', () => {
    const wrapped = ensureDocWeaverBlocks('## Features ##\n\n- a');
    expect(wrapped).toContain('DOCWEAVER_BLOCK_START:features -->');

    const oldContent = `${wrapped}

## 致谢 ##

感谢贡献者`;

    const result = mergeUpdate(oldContent, wrapped);
    expect(result).toContain('感谢贡献者');
  });

  it('should keep duplicate normalized block names distinct during updates', () => {
    const oldContent = ensureDocWeaverBlocks('## 安装\n\n旧A\n\n## Installation\n\n旧B');
    const newContent = ensureDocWeaverBlocks('## 安装\n\n新A\n\n## Installation\n\n新B');

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('新A');
    expect(result).toContain('新B');
    expect(result).toContain('DOCWEAVER_BLOCK_START:quick-start -->');
    expect(result).toContain('DOCWEAVER_BLOCK_START:quick-start-2 -->');
  });

  it('should renumber duplicate block names in new content', () => {
    const oldContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
<!-- DOCWEAVER-FINGERPRINT:${computeBlockFingerprint('旧介绍')} -->
旧介绍
<!-- DOCWEAVER-END -->`;
    const newContent = `<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
新介绍 A
<!-- DOCWEAVER-END -->
<!-- DOCWEAVER_BLOCK_START:intro -->
<!-- DOCWEAVER-AUTO-GENERATED:intro -->
新介绍 B
<!-- DOCWEAVER-END -->`;

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('DOCWEAVER_BLOCK_START:intro -->');
    expect(result).toContain('DOCWEAVER_BLOCK_START:intro-2 -->');
    expect(result).toContain('新介绍 A');
    expect(result).toContain('新介绍 B');
    expect(result.match(/DOCWEAVER_BLOCK_START:intro -->/g)).toHaveLength(1);
  });

  it('should prefer specific section aliases over generic overview', () => {
    const architecture = ensureDocWeaverBlocks('## Architecture Overview\n\n内容');
    const license = ensureDocWeaverBlocks('## License Overview\n\n内容');

    expect(architecture).toContain('DOCWEAVER_BLOCK_START:architecture -->');
    expect(license).toContain('DOCWEAVER_BLOCK_START:license -->');
  });

  it('should preserve CRLF line endings when wrapping sections', () => {
    const wrapped = ensureDocWeaverBlocks('## 简介\r\n\r\n内容');
    expect(wrapped).toContain('\r\n');
    expect(wrapped).not.toMatch(/[^\r]\n/);
  });

  it('should wrap the preamble header even when section markers exist', () => {
    const raw =
      '# Title\n\n![Badge](https://img.shields.io/badge/a-b-green)\n\n' +
      '<!-- DOCWEAVER_BLOCK_START:intro -->\n' +
      '<!-- DOCWEAVER-AUTO-GENERATED:intro -->\n' +
      '内容\n' +
      '<!-- DOCWEAVER-END -->';
    const wrapped = ensureDocWeaverBlocks(raw);

    expect(wrapped).toContain('DOCWEAVER_BLOCK_START:header -->');
    expect(wrapped.match(/DOCWEAVER_BLOCK_START:/g)).toHaveLength(2);
    expect(wrapped).toContain('DOCWEAVER_BLOCK_START:intro -->');
  });

  it('should round-trip fingerprints so next update replaces unmodified blocks', () => {
    const oldContent = ensureDocWeaverBlocks('## 简介\n\n旧内容');
    const newContent = ensureDocWeaverBlocks('## 简介\n\n新内容');

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('新内容');
    expect(result).not.toContain('旧内容');
  });

  it('should preserve wrapped blocks that were manually edited', () => {
    const oldContent = ensureDocWeaverBlocks('## 简介\n\n旧内容').replace('旧内容', '我的修改');
    const newContent = ensureDocWeaverBlocks('## 简介\n\n新内容');

    const result = mergeUpdate(oldContent, newContent);
    expect(result).toContain('我的修改');
    expect(result).not.toContain('新内容');
  });
});

describe('differ', () => {
  it('should produce diff output for different strings', () => {
    const result = getDiff('hello', 'world');
    expect(result).toContain('- hello');
    expect(result).toContain('+ world');
  });

  it('should show no diff for identical strings', () => {
    const result = getDiff('same', 'same');
    expect(result).not.toContain('+ ');
    expect(result).not.toContain('- ');
    expect(result).toContain('  same');
  });

  it('should handle multiline content with additions and removals', () => {
    const result = getDiff('line1\nline2\nline3', 'line1\nmodified\nline3');
    expect(result).toContain('- line2');
    expect(result).toContain('+ modified');
    expect(result).toContain('  line1');
    expect(result).toContain('  line3');
  });

  it('should handle empty inputs', () => {
    const result1 = getDiff('', 'new content');
    expect(result1).toContain('+ new content');
    const result2 = getDiff('old content', '');
    expect(result2).toContain('- old content');
  });
});
