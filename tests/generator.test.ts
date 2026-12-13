import { ProjectContext } from '../src/types/context';
import type { ProjectMetadata } from '../src/types/context';

// 模拟 LLM 客户端，返回可控的原始内容
const mockGenerateDocs = jest.fn();

jest.mock('../src/llm/client', () => ({
  generateDocs: (...args: unknown[]) => mockGenerateDocs(...args),
}));

// 确保 prompt 和 templates 正常工作（不模拟）
import { generateReadme } from '../src/core/generator';
import { mergeUpdate } from '../src/core/merger';

const baseContext: ProjectContext = {
  tree: 'src/\n  index.ts',
  metadata: { name: 'test-project', version: '1.0.0' },
  snippets: [{ path: 'src/index.ts', content: 'const x = 1;', language: 'typescript' }],
  totalTokens: 100,
};

describe('generator quality checks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should add DocWeaver blocks when LLM output omits them', async () => {
    mockGenerateDocs.mockResolvedValue('# My Project\n\n## 简介\n\n一个好项目');
    const result = await generateReadme(baseContext);
    expect(result).toContain('DOCWEAVER_BLOCK_START:');
    expect(result).toContain('DOCWEAVER-AUTO-GENERATED:');
    expect(result).toContain('DOCWEAVER-FINGERPRINT:');
  });

  it('should add fingerprints so later manual edits are preserved', async () => {
    mockGenerateDocs.mockResolvedValue(
      '# P\n\n<!-- DOCWEAVER_BLOCK_START:intro -->\n' +
        '<!-- DOCWEAVER-AUTO-GENERATED:intro -->\n原始简介\n<!-- DOCWEAVER-END -->\n\n' +
        '## 功能\n\n- **特性**：说明',
    );
    const result = await generateReadme(baseContext);
    expect(result).toContain('DOCWEAVER-FINGERPRINT:');

    const edited = result.replace('原始简介', '人工修改后的简介');
    const merged = mergeUpdate(edited, result);

    expect(merged).toContain('人工修改后的简介');
    expect(merged).not.toContain('原始简介');
  });

  it('should strip a code fence wrapping the entire document', async () => {
    mockGenerateDocs.mockResolvedValue(
      '```markdown\n# P\n\n## 简介\n\n这是一个十五字以上的项目描述内容\n```',
    );
    const result = await generateReadme(baseContext);
    expect(result).not.toMatch(/^```markdown/);
    expect(result).toContain('# P');
  });

  describe('1. placeholder image', () => {
    it('should prepend placeholder image when LLM output lacks one', async () => {
      mockGenerateDocs.mockResolvedValue('# My Project\n\n## 简介\n\n一个好项目');
      const result = await generateReadme(baseContext);
      expect(result).toContain('via.placeholder.com');
      expect(result).toContain('替换为实际截图');
    });

    it('should NOT add placeholder when LLM output already has one', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# My Project\n\n![Demo](https://via.placeholder.com/800x400?text=Demo)\n\n## 简介\n\n一个好项目',
      );
      const result = await generateReadme(baseContext);
      // 只应有一个 via.placeholder.com（LLM 输出的那个）
      const matches = result.match(/via\.placeholder\.com/g);
      expect(matches).toHaveLength(1);
    });

    it('should add a placeholder when the URL only appears in a code fence', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# My Project\n\n```markdown\n![Demo](https://via.placeholder.com/800x400?text=Demo)\n```\n\n## 简介\n\n一个好项目',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('替换为实际截图');
      expect((result.match(/via\.placeholder\.com/g) ?? []).length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('2. logo centering', () => {
    it('should wrap H1 in centered div when not already centered', async () => {
      mockGenerateDocs.mockResolvedValue('# DocWeaver\n\n## 简介\n\n一个好项目');
      const result = await generateReadme(baseContext);
      expect(result).toContain('<div align="center">');
      expect(result).toContain('</div>');
      expect(result).toContain('# DocWeaver');
      // 标题应在 div 标签内
      const divStart = result.indexOf('<div align="center">');
      const h1Pos = result.indexOf('# DocWeaver');
      const divEnd = result.indexOf('</div>');
      expect(h1Pos).toBeGreaterThan(divStart);
      expect(h1Pos).toBeLessThan(divEnd);
    });

    it('should NOT wrap when content already has centered div', async () => {
      const content = '<div align="center">\n\n# DocWeaver\n\n</div>\n\n## 简介\n\n一个好项目';
      mockGenerateDocs.mockResolvedValue(content);
      const result = await generateReadme(baseContext);
      // 不应出现第二个 div
      const divMatches = result.match(/<div align="center">/g);
      expect(divMatches).toHaveLength(1);
    });

    it('should recognize alternative align="center" wrappers', async () => {
      mockGenerateDocs.mockResolvedValue(
        "<div align='center'>\n\n# DocWeaver\n\n</div>\n\n## 简介\n\n一个好项目",
      );
      const result = await generateReadme(baseContext);
      expect(result.match(/align\s*=\s*['"]center['"]/gi) ?? []).toHaveLength(1);
    });

    it('should recognize unquoted aligment attributes', async () => {
      mockGenerateDocs.mockResolvedValue(
        '<div align=center>\n\n# DocWeaver\n\n</div>\n\n## 简介\n\n一个好项目',
      );
      const result = await generateReadme(baseContext);
      expect(result.match(/align\s*=\s*["']?center["']?/gi) ?? []).toHaveLength(1);
    });

    it('should not treat an inline centered-tag mention as a header wrapper', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# DocWeaver\n\n使用 `<div align="center">` 可以居中内容。\n\n## 简介\n\n一个好项目',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('<div align="center">\n\n# DocWeaver');
    });

    it('should wrap the title even when a div only appears in a code fence', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# MyTitle\n\n```html\n<div align="center">示例</div>\n```\n\n## 简介\n\n一个好项目',
      );
      const result = await generateReadme(baseContext);
      const divMatches = result.match(/<div align="center">/g);
      expect(divMatches).toHaveLength(2);
      const h1Pos = result.indexOf('# MyTitle');
      expect(result.indexOf('<div align="center">')).toBeLessThan(h1Pos);
    });

    it('should ignore H1 lines inside code fences when centering', async () => {
      mockGenerateDocs.mockResolvedValue(
        '```markdown\n# Fake Title\n```\n\n# Real Title\n\n## 简介\n\n一个好项目',
      );
      const result = await generateReadme(baseContext);
      const divStart = result.indexOf('<div align="center">');
      const realPos = result.indexOf('# Real Title');
      const fakePos = result.indexOf('# Fake Title');

      expect(divStart).toBeLessThan(realPos);
      expect(divStart).toBeGreaterThan(fakePos);
    });

    it('should correctly position closing div after title even with duplicate title text', async () => {
      // Bug 回归：标题文本在内容中重复出现时，闭合 div 应在正确位置
      const content = '# MyTitle\n\n## 简介\n\nMyTitle 是一个工具\n\n## 使用\n\n运行 MyTitle';
      mockGenerateDocs.mockResolvedValue(content);
      const result = await generateReadme(baseContext);
      const divStart = result.indexOf('<div align="center">');
      const divEnd = result.indexOf('</div>');
      const h2Pos = result.indexOf('## 简介');
      // </div> 应在 ## 简介 之前
      expect(divEnd).toBeLessThan(h2Pos);
      expect(divStart).toBeLessThan(divEnd);
    });
  });

  describe('3. badge injection', () => {
    it('should inject default badges when LLM output has fewer than 3', async () => {
      mockGenerateDocs.mockResolvedValue(
        '<div align="center">\n\n# DocWeaver\n\n</div>\n\n## 简介\n\n一个好项目',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('img.shields.io');
      expect(result).toContain('version-1.0.0-blue');
      expect(result).toContain('license-TBD-green');
    });

    it('should not duplicate badges that already exist', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n![Version](https://img.shields.io/badge/version-1.0.0-blue)\n' +
          '![Stars](https://img.shields.io/badge/stars-1k-yellow)\n\n' +
          '## 简介\n\n这是一个十五字以上的项目描述内容',
      );
      const result = await generateReadme(baseContext);

      expect(result.match(/version-1\.0\.0-blue/g)).toHaveLength(1);
      expect(result).toContain('badge/license-');
    });

    it('should derive license and ecosystem badges from metadata', async () => {
      mockGenerateDocs.mockResolvedValue('# Go App\n\n## 简介\n\n一个 Go 项目');
      const result = await generateReadme({
        ...baseContext,
        metadata: {
          name: 'go-app',
          version: '2.0.0',
          license: 'MIT',
          packageManager: 'go',
          goVersion: '1.22',
        },
      });
      expect(result).toContain('license-MIT-green');
      expect(result).toContain('go-1.22-00ADD8');
    });

    it('should NOT inject badges when LLM output already has 3+', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# DocWeaver\n\n![Version](https://img.shields.io/badge/version-1.0.0-blue)\n![License](https://img.shields.io/badge/license-GPL%20v3-green)\n![Node](https://img.shields.io/badge/node-18-brightgreen)\n\n## 简介\n\n好项目',
      );
      const result = await generateReadme(baseContext);
      // 不应注入额外的版本徽章
      const versionMatches = result.match(/version-1\.0\.0-blue/g);
      expect(versionMatches).toHaveLength(1);
    });

    it('should inject badges inside the centered header div, not in code blocks', async () => {
      // Bug 回归：当 ## 出现在代码块内时，徽章不应插入到代码块内
      mockGenerateDocs.mockResolvedValue(
        '<div align="center">\n\n# DocWeaver\n\n</div>\n\n```markdown\n## 示例标题\n示例内容\n```\n\n## 简介\n\n一个好项目',
      );
      const result = await generateReadme(baseContext);
      const divEnd = result.indexOf('</div>');
      const badgePos = result.indexOf('img.shields.io');
      // 徽章应位于居中头部 div 内（</div> 之前），且不在代码块内
      expect(badgePos).toBeLessThan(divEnd);
      expect(badgePos).toBeLessThan(result.indexOf('```markdown'));
    });

    it('should not insert badges into code fences when no div exists', async () => {
      mockGenerateDocs.mockResolvedValue(
        'Intro text\n\n```markdown\n## 示例标题\n</div>\n```\n\n更多内容',
      );
      const result = await generateReadme(baseContext);
      const openingFence = result.indexOf('```markdown');
      const closingFence = result.indexOf('```', openingFence + 1);
      const badgePos = result.indexOf('img.shields.io');

      expect(closingFence).toBeGreaterThan(openingFence);
      expect(badgePos).toBeGreaterThan(closingFence);
    });

    it('should insert badges before first H2 when no centered div exists', async () => {
      mockGenerateDocs.mockResolvedValue('# DocWeaver\n\n## 简介\n\n一个好项目');
      const result = await generateReadme(baseContext);
      const badgePos = result.indexOf('img.shields.io');
      const h2Pos = result.indexOf('## 简介');
      expect(badgePos).toBeLessThan(h2Pos);
    });

    it('should inject badges inside </p> when no centered div exists', async () => {
      mockGenerateDocs.mockResolvedValue(
        '<p align="center">\n\n# DocWeaver\n\n</p>\n\n## 简介\n\n一个好项目',
      );
      const result = await generateReadme(baseContext);
      const pEnd = result.indexOf('</p>');
      const badgePos = result.indexOf('img.shields.io');
      expect(badgePos).toBeLessThan(pEnd);
    });

    it('should inject badges when the document has no H2 at all', async () => {
      mockGenerateDocs.mockResolvedValue('# P');
      const result = await generateReadme(baseContext);
      expect(result).toContain('img.shields.io');
    });

    it('should ignore badges inside code fences when counting', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n```markdown\n' +
          '![A](https://img.shields.io/badge/a-b-green)\n' +
          '![B](https://img.shields.io/badge/b-c-green)\n' +
          '![C](https://img.shields.io/badge/c-d-green)\n' +
          '```\n\n## 简介\n\n这是一个十五字以上的项目描述内容',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('version-1.0.0-blue');
    });

    it('should insert badges before the first H2 when there is no H1 either', async () => {
      mockGenerateDocs.mockResolvedValue('Plain text\n\n## 简介\n\n一个好项目');
      const result = await generateReadme(baseContext);
      const badgePos = result.indexOf('img.shields.io');
      const h2Pos = result.indexOf('## 简介');
      expect(badgePos).toBeGreaterThan(-1);
      expect(badgePos).toBeLessThan(h2Pos);
    });

    it('should append badges at the end when there is no heading at all', async () => {
      mockGenerateDocs.mockResolvedValue('Plain text');
      const result = await generateReadme(baseContext);
      expect(result).toContain('img.shields.io');
    });

    const ecosystemCases: Array<[Partial<ProjectMetadata>, string]> = [
      [{ packageManager: 'cargo' }, 'rust-crate-orange'],
      [{ packageManager: 'cargo', rustVersion: '1.70' }, 'rust-1.70-orange'],
      [{ packageManager: 'pip' }, 'python-3.x-blue'],
      [{ packageManager: 'uv' }, 'python-3.x-blue'],
      [{ packageManager: 'composer' }, 'php-8.x-777BB4'],
      [{ packageManager: 'pub' }, 'dart-3.x-0175C2'],
      [{ packageManager: 'maven' }, 'java-17%2B-red'],
      [{ packageManager: 'maven', javaVersion: '11' }, 'java-11-red'],
      [{ packageManager: 'npm', nodeVersion: '>=22' }, 'node-%3E%3D22-brightgreen'],
      [{ packageManager: 'npm' }, 'language-JavaScript-yellow'],
      [{}, 'PRs-welcome-brightgreen'],
    ];

    it.each(ecosystemCases)(
      'should derive ecosystem badge for %j',
      async (extraMeta, expectedBadge) => {
        mockGenerateDocs.mockResolvedValue(
          '<div align="center">\n\n# P\n\n</div>\n\n## 简介\n\n这是一个十五字以上的项目描述内容',
        );
        const result = await generateReadme({
          ...baseContext,
          metadata: { ...baseContext.metadata, ...extraMeta },
        });
        expect(result).toContain(expectedBadge);
      },
    );

    it('should include the detected Python version in the badge', async () => {
      mockGenerateDocs.mockResolvedValue(
        '<div align="center">\n\n# P\n\n</div>\n\n## 简介\n\n这是一个十五字以上的项目描述内容',
      );
      const result = await generateReadme({
        ...baseContext,
        metadata: { ...baseContext.metadata, packageManager: 'pip', pythonVersion: '3.11' },
      });
      expect(result).toContain('python-3.11-blue');
    });

    it('should include detected PHP and Dart versions in badges', async () => {
      mockGenerateDocs.mockResolvedValue(
        '<div align="center">\n\n# P\n\n</div>\n\n## 简介\n\n这是一个十五字以上的项目描述内容',
      );
      const php = await generateReadme({
        ...baseContext,
        metadata: { ...baseContext.metadata, packageManager: 'composer', phpVersion: '8.2' },
      });
      const dart = await generateReadme({
        ...baseContext,
        metadata: { ...baseContext.metadata, packageManager: 'pub', dartVersion: '3.2' },
      });

      expect(php).toContain('php-8.2-777BB4');
      expect(dart).toContain('dart-3.2-0175C2');
    });
  });

  describe('4. feature list', () => {
    it('should warn when features are neither bold-listed nor tabulated', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 简介\n\n这是一个十五字以上的项目描述内容\n\n## 安装\n\n```bash\nnpm install\n```\n\n## License\n\nMIT',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('功能特性');
    });

    it('should ignore feature markers inside code fences', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n```markdown\n- **Feature**: x\n```\n\n## 简介\n\n这是一个十五字以上的项目描述内容',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('功能特性：建议使用');
    });

    it('should not be satisfied by a table from another section', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 简介\n\n这是一个十五字以上的项目描述内容\n\n' +
          '## 功能特性\n\n- 快速\n- 简单\n\n' +
          '## 技术栈\n\n| 技术 | 说明 |\n|------|------|\n| TS | 类型 |\n\n## License\n\nMIT',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('功能特性：建议使用');
    });

    it('should accept a table inside the features section', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 简介\n\n这是一个十五字以上的项目描述内容\n\n' +
          '## 功能特性\n\n| 特性 | 说明 |\n|------|------|\n| 快 | 好 |\n\n## License\n\nMIT',
      );
      const result = await generateReadme(baseContext);
      expect(result).not.toContain('功能特性：建议使用');
    });

    it('should scope the feature check to 功能列表 headings', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 简介\n\n这是一个十五字以上的项目描述内容\n\n' +
          '## 功能列表\n\n- 快速\n- 简单\n\n' +
          '## 技术栈\n\n| 技术 | 说明 |\n|------|------|\n| TS | 类型 |\n\n## License\n\nMIT',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('功能特性：建议使用');
    });
  });

  describe('5. installation code block', () => {
    it('should inject install command when no bash code block and heading exists', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# DocWeaver\n\n## 安装\n\n请安装本工具\n\n## 简介\n\n好项目',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('```bash');
      expect(result).toContain('npm install');
    });

    it('should not inject install commands when subsections contain a bash block', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 快速开始\n\n### 前置条件\n\nNode 20\n\n### 安装\n\n```bash\nnpm install\n```\n\n## 简介\n\n这是一个十五字以上的项目描述内容',
      );
      const result = await generateReadme(baseContext);
      expect(result).not.toContain('# 安装依赖');
      expect(result.match(/npm install/g)).toHaveLength(1);
    });

    it('should accept PowerShell command blocks as installation examples', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 安装\n\n```powershell\nnpm install\n```\n\n## 简介\n\n这是一个十五字以上的项目描述内容',
      );
      const result = await generateReadme(baseContext);
      expect(result).not.toContain('# 安装依赖');
    });

    it('should accept bash blocks under 快速上手 headings', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 快速上手\n\n```bash\nnpm install\n```\n\n## 简介\n\n这是一个十五字以上的项目描述内容',
      );
      const result = await generateReadme(baseContext);
      expect(result).not.toContain('# 安装依赖');
      expect(result.match(/npm install/g)).toHaveLength(1);
    });

    it('should append an installation section when a package manager is known', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 简介\n\n这是一个十五字以上的项目描述内容\n\n## License\n\nMIT',
      );
      const result = await generateReadme({
        ...baseContext,
        metadata: { ...baseContext.metadata, packageManager: 'go' },
      });

      expect(result).toContain('## 安装');
      expect(result).toContain('go mod download');
      expect(result).not.toContain('安装步骤：缺少');
    });

    it('should still inject when subsections lack a code block', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 快速开始\n\n### 前置条件\n\nNode 20\n\n## 简介\n\n这是一个十五字以上的项目描述内容',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('# 安装依赖');
    });

    it('should use uv install command for uv projects', async () => {
      mockGenerateDocs.mockResolvedValue('# P\n\n## 安装\n\n请安装');
      const result = await generateReadme({
        ...baseContext,
        metadata: { ...baseContext.metadata, packageManager: 'uv' },
      });
      expect(result).toContain('uv sync');
      expect(result).not.toContain('npm install');
    });

    it('should use composer install command for PHP projects', async () => {
      mockGenerateDocs.mockResolvedValue('# P\n\n## 安装\n\n请安装');
      const result = await generateReadme({
        ...baseContext,
        metadata: { ...baseContext.metadata, packageManager: 'composer' },
      });
      expect(result).toContain('composer install');
      expect(result).not.toContain('npm install');
    });

    it('should use dart pub get for Dart projects', async () => {
      mockGenerateDocs.mockResolvedValue('# P\n\n## 安装\n\n请安装');
      const result = await generateReadme({
        ...baseContext,
        metadata: { ...baseContext.metadata, packageManager: 'pub' },
      });
      expect(result).toContain('dart pub get');
      expect(result).not.toContain('npm install');
    });

    const installCases: Array<[string, string]> = [
      ['yarn', 'yarn install'],
      ['pnpm', 'pnpm install'],
      ['bun', 'bun install'],
      ['go', 'go mod download'],
      ['cargo', 'cargo build'],
      ['poetry', 'poetry install'],
      ['pipenv', 'pipenv install'],
      ['pdm', 'pdm install'],
      ['maven', 'mvn install'],
      ['gradle', 'gradle build'],
    ];

    it.each(installCases)(
      'should use the %s install command',
      async (packageManager, expectedCommand) => {
        mockGenerateDocs.mockResolvedValue('# P\n\n## 安装\n\n请安装');
        const result = await generateReadme({
          ...baseContext,
          metadata: { ...baseContext.metadata, packageManager },
        });
        expect(result).toContain(expectedCommand);
      },
    );

    it('should provide both poetry and pip commands for mixed Python projects', async () => {
      mockGenerateDocs.mockResolvedValue('# P\n\n## 安装\n\n请安装');
      const result = await generateReadme({
        ...baseContext,
        metadata: { ...baseContext.metadata, packageManager: 'poetry/pip' },
      });
      expect(result).toContain('poetry install');
      expect(result).toContain('pip install -r requirements.txt');
    });

    it('should NOT inject when bash code block already exists', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# DocWeaver\n\n## 安装\n\n```Bash\nnpm install docweaver\n```\n\n## 简介\n\n好项目',
      );
      const result = await generateReadme(baseContext);
      // 只应有一个 npm install（原始的那个）
      const installMatches = result.match(/npm install/g);
      expect(installMatches).toHaveLength(1);
    });

    it('should inject when bash blocks only exist in other sections', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 示例\n\n```bash\necho demo\n```\n\n## 安装\n\n说明文字',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('echo demo');
      expect(result).toContain('npm install');
    });

    it('should ignore install headings inside code fences', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# DocWeaver\n\n```markdown\n## 安装\n```\n\n## 简介\n\n好项目',
      );
      const result = await generateReadme(baseContext);
      expect(result).not.toContain('```bash');
      expect(result).toContain('安装步骤');
    });

    it('should inject after the first real heading following a code fence', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# DocWeaver\n\n```markdown\n## 安装\n```\n\n## 安装\n\n请安装本工具',
      );
      const result = await generateReadme(baseContext);
      const bashPos = result.indexOf('```bash');
      const realHeadingPos = result.lastIndexOf('## 安装');
      expect(bashPos).toBeGreaterThan(realHeadingPos);
    });
  });

  describe('6. license section', () => {
    it('should append license section when missing', async () => {
      mockGenerateDocs.mockResolvedValue('# DocWeaver\n\n## 简介\n\n好项目');
      const result = await generateReadme(baseContext);
      expect(result).toContain('## 许可证');
    });

    it('should fill the appended license section from metadata', async () => {
      mockGenerateDocs.mockResolvedValue('# DocWeaver\n\n## 简介\n\n好项目');
      const result = await generateReadme({
        ...baseContext,
        metadata: { ...baseContext.metadata, license: 'MIT' },
      });
      expect(result).toContain('## 许可证\n\nMIT');
    });

    it('should NOT append license section when already present', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# DocWeaver\n\n## 简介\n\n好项目\n\n## License\n\nGPL-3.0',
      );
      const result = await generateReadme(baseContext);
      const licenseMatches = result.match(/## (?:许可证|License)/g);
      expect(licenseMatches).toHaveLength(1);
    });

    it('should NOT duplicate a decorated license heading', async () => {
      mockGenerateDocs.mockResolvedValue('# DocWeaver\n\n## 📄 License\n\nMIT');
      const result = await generateReadme(baseContext);
      const licenseMatches = result.match(/^##\s+.*License\s*$/gim);
      expect(licenseMatches).toHaveLength(1);
    });

    it('should recognize Chinese open-source license headings', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# DocWeaver\n\n## 简介\n\n好项目\n\n## 开源协议\n\nMIT License',
      );
      const result = await generateReadme(baseContext);
      expect(result).not.toContain('## 许可证');
      expect(result.match(/^##\s+.*开源协议/gm)).toHaveLength(1);
    });

    it('should fill an empty license section from metadata', async () => {
      mockGenerateDocs.mockResolvedValue('# DocWeaver\n\n## 许可证\n\n## 简介\n\n一个好项目');
      const result = await generateReadme({
        ...baseContext,
        metadata: { ...baseContext.metadata, license: 'MIT' },
      });

      expect(result.match(/^##\s+许可证\s*$/gm)).toHaveLength(1);
      expect(result).toContain('MIT');
      expect(result).not.toContain('待补充');
    });

    it('should fill an empty license section with a placeholder when unknown', async () => {
      mockGenerateDocs.mockResolvedValue('# DocWeaver\n\n## 许可证\n\n## 简介\n\n一个好项目');
      const result = await generateReadme(baseContext);

      expect(result.match(/^##\s+许可证\s*$/gm)).toHaveLength(1);
      expect(result).toContain('待补充');
    });

    it('should add a license section when the heading only appears inside a code fence', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# DocWeaver\n\n```markdown\n## License\nMIT\n```\n\n## 简介\n\n一个好项目',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('## 许可证');
    });
  });

  describe('7. description length', () => {
    it('should trim description exceeding 40 characters', async () => {
      const longDesc =
        '这是一个非常非常非常非常非常非常非常非常非常非常长的项目描述应该被截断到40字以内处理';
      mockGenerateDocs.mockResolvedValue(
        `# DocWeaver\n\n## 项目简介\n\n${longDesc}\n\n## 功能\n\n特性一`,
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('...');
      expect(result).not.toContain(longDesc);
    });

    it('should truncate a description longer than 100 characters without leaving the tail', async () => {
      const longDesc = '开始' + '很长的描述'.repeat(30) + '结束标记';
      mockGenerateDocs.mockResolvedValue(
        `# DocWeaver\n\n## 项目简介\n\n${longDesc}\n\n## 功能\n\n- **特性**：说明`,
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('...');
      expect(result).not.toContain('结束标记');
    });

    it('should trim long English descriptions at word boundaries', async () => {
      const longDesc = 'Implementing a high performance data pipeline for analytics workloads';
      mockGenerateDocs.mockResolvedValue(
        `# DocWeaver\n\n## 项目简介\n\n${longDesc}\n\n## 功能\n\n- **特性**：说明`,
      );
      const result = await generateReadme(baseContext);
      const line = result.split('\n').find((l) => l.startsWith('Implementing'));

      expect(line).toBeDefined();
      expect(line).toMatch(/\.\.\.$/);
      expect(line).not.toContain('workloads');
      expect(line!.replace(/\.\.\.$/, '').trimEnd()).toMatch(/[A-Za-z]$/);
    });

    it('should not split surrogate pairs when trimming descriptions', async () => {
      const longDesc = '一款用于数据分析与可视化报表的现代化工具🚀' + '很长的描述'.repeat(10);
      mockGenerateDocs.mockResolvedValue(
        `# DocWeaver\n\n## 项目简介\n\n${longDesc}\n\n## 功能\n\n- **特性**：说明`,
      );
      const result = await generateReadme(baseContext);
      expect(result).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    });

    it('should ignore description headings inside code fences', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n```markdown\n## 简介\n这是代码里的假简介文本超过十五个字\n```\n\n## 功能\n\n- **特性**：说明',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('这是代码里的假简介文本超过十五个字');
      expect(result).toContain('建议添加一句');
    });

    it('should continue searching when an earlier matching heading has no text', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## About\n\n## 简介\n\n这是一个足够长的项目描述文本\n\n## 功能\n\n- **特性**：说明',
      );
      const result = await generateReadme(baseContext);
      expect(result).not.toContain('建议添加一句');
    });

    it('should skip images and tables when reading the description', async () => {
      const image = '![logo](https://example.com/logo.png)';
      mockGenerateDocs.mockResolvedValue(
        `# P\n\n## 简介\n\n${image}\n\n| 名称 | 值 |\n|------|----|\n| a | b |\n\n这是一个足够长的项目描述文本\n\n## 功能\n\n- **特性**：说明`,
      );
      const result = await generateReadme(baseContext);

      expect(result).toContain(image);
      expect(result).toContain('这是一个足够长的项目描述文本');
      expect(result).not.toContain('建议添加一句');
    });

    it('should recognize closed ATX description headings', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 简介 ##\n\n这是一个十五字以上的项目描述内容\n\n## 功能\n\n- **特性**：说明',
      );
      const result = await generateReadme(baseContext);
      expect(result).not.toContain('建议添加一句');
    });

    it('should recognize alternative Chinese description headings', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 项目介绍\n\n这是一个十五字以上的项目描述内容\n\n## 功能\n\n- **特性**：说明',
      );
      const result = await generateReadme(baseContext);
      expect(result).not.toContain('建议添加一句');
    });

    it('should inject a description section from metadata when missing', async () => {
      mockGenerateDocs.mockResolvedValue('# P\n\n## 功能\n\n- **特性**：说明');
      const result = await generateReadme({
        ...baseContext,
        metadata: { ...baseContext.metadata, description: '一个用于文档生成的小工具' },
      });

      expect(result).toContain('## 项目简介');
      expect(result).toContain('一个用于文档生成的小工具');
      expect(result).not.toContain('建议添加一句');
      expect(result.indexOf('## 项目简介')).toBeLessThan(result.indexOf('## 功能'));
    });

    it('should use the English description heading for English output', async () => {
      mockGenerateDocs.mockResolvedValue('# P\n\n## Features\n\n- **Feature**: x');
      const result = await generateReadme({
        ...baseContext,
        metadata: {
          ...baseContext.metadata,
          language: 'en',
          description: 'A small tool for generating docs',
        },
      });

      expect(result).toContain('## Description');
      expect(result).not.toContain('## 项目简介');
    });

    it('should fill an existing empty description heading instead of duplicating it', async () => {
      mockGenerateDocs.mockResolvedValue('# P\n\n## 简介\n\n## 功能\n\n- **特性**：说明');
      const result = await generateReadme({
        ...baseContext,
        metadata: { ...baseContext.metadata, description: '一个用于文档生成的小工具' },
      });

      expect(result.match(/^##\s+简介\s*$/gm)).toHaveLength(1);
      expect(result).not.toContain('## 项目简介');
      expect(result).toContain('一个用于文档生成的小工具');
    });
  });

  describe('9. FAQ at beginning', () => {
    it('should warn when FAQ appears at the beginning of document', async () => {
      const lines = [
        '# DocWeaver\n',
        '## FAQ\n\nQ: 怎么用？\n',
        ...Array(200).fill('filler line\n'),
      ];
      mockGenerateDocs.mockResolvedValue(lines.join(''));
      const result = await generateReadme(baseContext);
      expect(result).toContain('FAQ');
      expect(result).toContain('常见问题');
      expect(result).toContain('文档生成提示');
    });

    it('should not warn for a FAQ heading inside a code fence', async () => {
      const lines = [
        '# DocWeaver\n',
        '```markdown\n## FAQ\n```\n',
        ...Array(200).fill('filler line\n'),
      ];
      mockGenerateDocs.mockResolvedValue(lines.join(''));
      const result = await generateReadme(baseContext);
      expect(result).not.toContain('常见问题（FAQ）不应放在文档开头');
    });
  });

  describe('10. disclaimer', () => {
    it('should always append disclaimer at the end', async () => {
      mockGenerateDocs.mockResolvedValue('# DocWeaver\n\n## 简介\n\n一个好项目');
      const result = await generateReadme(baseContext);
      expect(result).toContain('AI 辅助生成');
      expect(result).toContain('以实际代码为准');
    });

    it('should not duplicate an existing disclaimer', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# DocWeaver\n\n## 简介\n\n一个好项目\n\n> 🤖 本文档由 AI 辅助生成，内容仅供参考，请以实际代码为准。',
      );
      const result = await generateReadme(baseContext);
      expect(result.match(/AI 辅助生成/g)).toHaveLength(1);
    });
  });

  describe('warn prefix', () => {
    it('should append warnings when quality issues exist', async () => {
      // 提供缺少多个必要元素的内容以触发警告
      mockGenerateDocs.mockResolvedValue('# DocWeaver\n\n## 介绍\n\n项目');
      const result = await generateReadme(baseContext);
      // 应该有警告标记
      expect(result).toContain('文档生成提示');
    });

    it('should warn when there are too many badges', async () => {
      const badges = Array.from(
        { length: 9 },
        (_, i) => `![B${i}](https://img.shields.io/badge/b-${i}-green)`,
      ).join('\n');
      mockGenerateDocs.mockResolvedValue(
        `# P\n\n${badges}\n\n## 简介\n\n这是一个十五字以上的项目描述内容\n\n## 安装\n\n\`\`\`bash\nnpm install\n\`\`\`\n\n## License\n\nMIT`,
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('徽章过多');
    });

    it('should warn when description is too short', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 简介\n\n这是一个短短的描述文本\n\n## 安装\n\n```bash\nnpm install\n```\n\n## License\n\nMIT',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('项目简介过短');
    });

    it('should warn when document is too long', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 简介\n\n这是一个十五字以上的项目描述内容\n\n' + 'filler\n'.repeat(520),
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('文档过长');
    });

    it('should warn when a small project document is long', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n## 简介\n\n这是一个十五字以上的项目描述内容\n\n' + 'filler\n'.repeat(250),
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('文档偏长');
    });

    it('should warn about technical jargon', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\nWebpack Babel ESLint\n\n## 简介\n\n这是一个十五字以上的项目描述内容',
      );
      const result = await generateReadme(baseContext);
      expect(result).toContain('技术名词');
    });

    it('should ignore technical jargon inside code fences', async () => {
      mockGenerateDocs.mockResolvedValue(
        '# P\n\n```js\nWebpack Babel ESLint\n```\n\n## 简介\n\n这是一个十五字以上的项目描述内容',
      );
      const result = await generateReadme(baseContext);
      expect(result).not.toContain('技术名词');
    });

    it('should warn when installation command block is missing', async () => {
      mockGenerateDocs.mockResolvedValue('# P\n\n## 简介\n\n这是一个十五字以上的项目描述内容');
      const result = await generateReadme(baseContext);
      expect(result).toContain('安装步骤');
    });
  });
});

describe('language handling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should use English post-checks when language=en', async () => {
    mockGenerateDocs.mockResolvedValue('# DocWeaver\n\n## Overview\n\nA tool for docs');
    const result = await generateReadme({
      ...baseContext,
      metadata: { ...baseContext.metadata, language: 'en' },
    });

    expect(result).toContain('## License');
    expect(result).not.toContain('## 许可证');
    expect(result).toContain('AI assistance');
    expect(result).not.toContain('文档生成提示');
  });

  it('should keep Chinese post-checks by default', async () => {
    mockGenerateDocs.mockResolvedValue('# DocWeaver\n\n## 简介\n\n一个好项目');
    const result = await generateReadme(baseContext);

    expect(result).toContain('## 许可证');
    expect(result).toContain('文档生成提示');
  });
});
