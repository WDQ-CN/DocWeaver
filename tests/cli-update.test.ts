// 模拟依赖模块
jest.mock('../src/core/pipeline', () => ({
  prepareContext: jest.fn(),
}));

jest.mock('../src/core/generator', () => ({
  generateReadme: jest.fn(),
}));

jest.mock('../src/core/merger', () => ({
  ...jest.requireActual('../src/core/merger'),
  mergeUpdate: jest.fn(),
  hasDocWeaverBlocks: jest.fn(),
}));

jest.mock('../src/utils/token', () => ({
  estimateTokens: jest.fn().mockReturnValue(100),
}));

jest.mock('ora', () => {
  const spinner = {
    start: jest.fn().mockReturnThis(),
    succeed: jest.fn().mockReturnThis(),
    fail: jest.fn().mockReturnThis(),
  };
  return jest.fn(() => spinner);
});

import { updateCommand } from '../src/cli/update';
import { prepareContext } from '../src/core/pipeline';
import { generateReadme } from '../src/core/generator';
import { mergeUpdate, hasDocWeaverBlocks } from '../src/core/merger';
import fs from 'fs-extra';
import path from 'path';

const mockPrepareContext = jest.mocked(prepareContext);
const mockGenerateReadme = jest.mocked(generateReadme);
const mockMergeUpdate = jest.mocked(mergeUpdate);
const mockHasDocWeaverBlocks = jest.mocked(hasDocWeaverBlocks);

const mockContext = {
  context: {
    tree: 'src/',
    metadata: { name: 'test', version: '1.0.0' },
    snippets: [],
    totalTokens: 50,
  },
  totalRedactions: 0,
};

const tmpDir = path.join(__dirname, 'fixtures', 'update-test');
const origCwd = process.cwd();

describe('updateCommand', () => {
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

  beforeAll(() => {
    fs.ensureDirSync(tmpDir);
  });

  afterAll(() => {
    fs.removeSync(tmpDir);
    logSpy.mockRestore();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrepareContext.mockReturnValue(mockContext);
    mockGenerateReadme.mockResolvedValue('# New README\n\n## 简介\n\n新内容');
    mockHasDocWeaverBlocks.mockReturnValue(false);
    // 清理测试用的 README
    fs.removeSync(path.join(tmpDir, 'README.md'));
    fs.removeSync(path.join(tmpDir, 'README.docweaver.md'));
    fs.removeSync(path.join(tmpDir, 'DOCS.md'));
    fs.removeSync(path.join(tmpDir, 'DOCS.docweaver.md'));
  });

  afterEach(() => {
    process.chdir(origCwd);
  });

  it('should exclude the output file from scanning', async () => {
    fs.writeFileSync(path.join(tmpDir, 'DOCS.md'), '# Old DOCS', 'utf-8');
    process.chdir(tmpDir);

    await updateCommand({ output: 'DOCS.md' });

    expect(mockPrepareContext).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        excludePaths: ['DOCS.md', 'DOCS.docweaver.md'],
      }),
    );
  });

  it('should detect English output language from an existing README', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'README.md'),
      '# Old README\n\nA project that generates docs.',
      'utf-8',
    );
    process.chdir(tmpDir);

    await updateCommand({});

    expect(mockPrepareContext).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ extraMeta: { language: 'en' } }),
    );
  });

  it('should let --language override the detected language', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# 旧文档\n\n中文内容', 'utf-8');
    process.chdir(tmpDir);

    await updateCommand({ language: 'EN' });

    expect(mockPrepareContext).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ extraMeta: { language: 'en' } }),
    );
  });

  it('should abort when the existing README is not valid UTF-8', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), Buffer.from([0xb0, 0xa1, 0xff]));
    process.chdir(tmpDir);

    await expect(updateCommand({})).rejects.toThrow(/UTF-8/);
  });

  it('should generate README from scratch when no existing README', async () => {
    process.chdir(tmpDir);
    await updateCommand({});

    expect(mockGenerateReadme).toHaveBeenCalledTimes(1);
    expect(mockMergeUpdate).not.toHaveBeenCalled();
    const written = fs.readFileSync(path.join(tmpDir, 'README.md'), 'utf-8');
    expect(written).toContain('# New README');
  });

  it('should call mergeUpdate when README has DocWeaver blocks', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Old README', 'utf-8');
    mockHasDocWeaverBlocks.mockReturnValue(true);
    mockMergeUpdate.mockReturnValue('# Merged README');
    process.chdir(tmpDir);

    await updateCommand({});

    expect(mockMergeUpdate).toHaveBeenCalledTimes(1);
    const written = fs.readFileSync(path.join(tmpDir, 'README.md'), 'utf-8');
    expect(written).toBe('# Merged README');
  });

  it('should update the custom output file when --output is provided', async () => {
    fs.writeFileSync(path.join(tmpDir, 'DOCS.md'), '# Old DOCS', 'utf-8');
    mockHasDocWeaverBlocks.mockReturnValue(true);
    mockMergeUpdate.mockReturnValue('# Merged DOCS');
    process.chdir(tmpDir);

    await updateCommand({ output: 'DOCS.md' });

    expect(mockMergeUpdate).toHaveBeenCalledTimes(1);
    expect(fs.readFileSync(path.join(tmpDir, 'DOCS.md'), 'utf-8')).toBe('# Merged DOCS');
    expect(fs.existsSync(path.join(tmpDir, 'README.md'))).toBe(false);
  });

  it('should create parent directories for a nested output path', async () => {
    process.chdir(tmpDir);

    await updateCommand({ output: 'docs/DOCS.md' });

    expect(fs.readFileSync(path.join(tmpDir, 'docs', 'DOCS.md'), 'utf-8')).toContain(
      '# New README',
    );
    fs.removeSync(path.join(tmpDir, 'docs'));
  });

  it('should write DOCS.docweaver.md for a hand-written custom output', async () => {
    fs.writeFileSync(path.join(tmpDir, 'DOCS.md'), '# Old DOCS', 'utf-8');
    mockHasDocWeaverBlocks.mockReturnValue(false);
    process.chdir(tmpDir);

    await updateCommand({ output: 'DOCS.md' });

    expect(fs.readFileSync(path.join(tmpDir, 'DOCS.md'), 'utf-8')).toBe('# Old DOCS');
    const alt = fs.readFileSync(path.join(tmpDir, 'DOCS.docweaver.md'), 'utf-8');
    expect(alt).toContain('# New README');
  });

  it('should NOT overwrite a hand-written README without blocks', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Old README', 'utf-8');
    mockHasDocWeaverBlocks.mockReturnValue(false);
    process.chdir(tmpDir);

    await updateCommand({});

    expect(mockMergeUpdate).not.toHaveBeenCalled();
    expect(fs.readFileSync(path.join(tmpDir, 'README.md'), 'utf-8')).toBe('# Old README');
    const alt = fs.readFileSync(path.join(tmpDir, 'README.docweaver.md'), 'utf-8');
    expect(alt).toContain('# New README');
    const allOutput = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(allOutput).toContain('未包含 DocWeaver 标记');
  });

  it('should preview the alt output for an unmarked README without writing', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Old README', 'utf-8');
    mockHasDocWeaverBlocks.mockReturnValue(false);
    process.chdir(tmpDir);

    await updateCommand({ preview: true });

    expect(fs.existsSync(path.join(tmpDir, 'README.docweaver.md'))).toBe(false);
    const allOutput = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(allOutput).toContain('将输出到 README.docweaver.md');
  });

  it('should reject a directory output target', async () => {
    fs.ensureDirSync(path.join(tmpDir, 'docs'));
    process.chdir(tmpDir);

    try {
      await expect(updateCommand({ output: 'docs' })).rejects.toThrow(/目录/);
    } finally {
      fs.removeSync(path.join(tmpDir, 'docs'));
    }
  });

  it('should preserve CRLF line endings when writing the alt file', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Old\r\n\r\ncontent\r\n', 'utf-8');
    mockHasDocWeaverBlocks.mockReturnValue(false);
    process.chdir(tmpDir);

    await updateCommand({});

    const alt = fs.readFileSync(path.join(tmpDir, 'README.docweaver.md'), 'utf-8');
    expect(alt).toContain('\r\n');
    expect(alt).not.toMatch(/[^\r]\n/);
  });

  it('should overwrite a hand-written README with --force', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Old README', 'utf-8');
    mockHasDocWeaverBlocks.mockReturnValue(false);
    process.chdir(tmpDir);

    await updateCommand({ force: true });

    expect(mockMergeUpdate).not.toHaveBeenCalled();
    const written = fs.readFileSync(path.join(tmpDir, 'README.md'), 'utf-8');
    expect(written).toContain('# New README');
  });

  it('should preserve CRLF line endings when forcing an overwrite', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Old\r\n\r\ncontent\r\n', 'utf-8');
    mockGenerateReadme.mockResolvedValue('# New\n\nline1\nline2');
    process.chdir(tmpDir);

    await updateCommand({ force: true });

    const written = fs.readFileSync(path.join(tmpDir, 'README.md'), 'utf-8');
    expect(written).toContain('# New');
    expect(written).toContain('\r\n');
    expect(written).not.toMatch(/[^\r]\n/);
  });

  it('should not rewrite the file when merged content is unchanged', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Old README', 'utf-8');
    mockHasDocWeaverBlocks.mockReturnValue(true);
    mockMergeUpdate.mockReturnValue('# Old README');
    process.chdir(tmpDir);

    await updateCommand({});

    expect(fs.readFileSync(path.join(tmpDir, 'README.md'), 'utf-8')).toBe('# Old README');
    const allOutput = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(allOutput).toContain('内容无变化');
  });

  it('should not write file with --preview flag', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Old README', 'utf-8');
    mockHasDocWeaverBlocks.mockReturnValue(true);
    mockMergeUpdate.mockReturnValue('# Preview README');
    process.chdir(tmpDir);

    await updateCommand({ preview: true });

    // README 应保持旧内容（preview 不写入）
    const content = fs.readFileSync(path.join(tmpDir, 'README.md'), 'utf-8');
    expect(content).toBe('# Old README');
  });

  it('should treat --dry-run as an alias of --preview', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Old README', 'utf-8');
    mockHasDocWeaverBlocks.mockReturnValue(true);
    mockMergeUpdate.mockReturnValue('# Dry Run README');
    process.chdir(tmpDir);

    await updateCommand({ dryRun: true });

    const content = fs.readFileSync(path.join(tmpDir, 'README.md'), 'utf-8');
    expect(content).toBe('# Old README');
    const allOutput = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(allOutput).toContain('预览变更');
  });

  it('should not write any file with --preview when no README exists', async () => {
    process.chdir(tmpDir);

    await updateCommand({ preview: true });

    expect(fs.existsSync(path.join(tmpDir, 'README.md'))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, 'README.docweaver.md'))).toBe(false);
    const allOutput = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(allOutput).toContain('预览');
  });

  it('should not create output directories in preview mode', async () => {
    process.chdir(tmpDir);

    await updateCommand({ output: 'preview-dir/DOCS.md', preview: true });

    expect(fs.existsSync(path.join(tmpDir, 'preview-dir'))).toBe(false);
    const allOutput = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(allOutput).toContain('预览');
  });
});
