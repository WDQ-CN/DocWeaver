// 模拟依赖模块
jest.mock('../src/core/pipeline', () => ({
  prepareContext: jest.fn(),
}));

jest.mock('../src/core/generator', () => ({
  generateReadme: jest.fn(),
}));

jest.mock('../src/core/differ', () => ({
  getDiff: jest.fn(),
}));

jest.mock('../src/core/merger', () => ({
  ...jest.requireActual('../src/core/merger'),
  mergeUpdate: jest.fn(),
  hasDocWeaverBlocks: jest.fn(),
}));

jest.mock('ora', () => {
  const spinner = {
    start: jest.fn().mockReturnThis(),
    succeed: jest.fn().mockReturnThis(),
    fail: jest.fn().mockReturnThis(),
  };
  return jest.fn(() => spinner);
});

import { diffCommand } from '../src/cli/diff';
import { prepareContext } from '../src/core/pipeline';
import { generateReadme } from '../src/core/generator';
import { getDiff } from '../src/core/differ';
import { mergeUpdate, hasDocWeaverBlocks } from '../src/core/merger';
import fs from 'fs-extra';
import path from 'path';

const mockPrepareContext = jest.mocked(prepareContext);
const mockGenerateReadme = jest.mocked(generateReadme);
const mockGetDiff = jest.mocked(getDiff);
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

const tmpDir = path.join(__dirname, 'fixtures', 'diff-test');
const origCwd = process.cwd();

describe('diffCommand', () => {
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  const originalExitCode = process.exitCode;

  beforeAll(() => {
    fs.ensureDirSync(tmpDir);
  });

  afterAll(() => {
    fs.removeSync(tmpDir);
    process.exitCode = originalExitCode;
    logSpy.mockRestore();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.exitCode = 0;
    mockPrepareContext.mockReturnValue(mockContext);
    mockGenerateReadme.mockResolvedValue('# New README');
    mockHasDocWeaverBlocks.mockReturnValue(false);
    fs.removeSync(path.join(tmpDir, 'README.md'));
    fs.removeSync(path.join(tmpDir, 'DOCS.md'));
  });

  afterEach(() => {
    process.chdir(origCwd);
  });

  it('should show diff when README exists', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Old README', 'utf-8');
    mockGetDiff.mockReturnValue('- # Old README\n+ # New README');
    process.chdir(tmpDir);

    await diffCommand({});

    expect(mockGetDiff).toHaveBeenCalledWith('# Old README', '# New README');
    const allOutput = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(allOutput).toContain('变更差异');
  });

  it('should align new content to the existing line endings when unmarked', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Old README\r\n\r\nText', 'utf-8');
    mockGenerateReadme.mockResolvedValue('# New README\n\nBody');
    mockGetDiff.mockReturnValue('diff output');
    process.chdir(tmpDir);

    await diffCommand({});

    expect(mockGetDiff).toHaveBeenCalledWith(
      '# Old README\r\n\r\nText',
      '# New README\r\n\r\nBody',
    );
  });

  it('should show preview when no README exists', async () => {
    process.chdir(tmpDir);

    await diffCommand({});

    expect(mockGetDiff).not.toHaveBeenCalled();
    const allOutput = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(allOutput).toContain('新生成内容预览');
    expect(allOutput).toContain('# New README');
  });

  it('should use custom source path', async () => {
    const customPath = path.join(tmpDir, 'docs', 'README.md');
    fs.ensureDirSync(path.dirname(customPath));
    fs.writeFileSync(customPath, '# Custom README', 'utf-8');
    mockGetDiff.mockReturnValue('diff output');
    process.chdir(tmpDir);

    await diffCommand({ source: 'docs/README.md' });

    expect(mockGetDiff).toHaveBeenCalledWith('# Custom README', '# New README');
  });

  it('should accept --output as an alias of --source', async () => {
    fs.writeFileSync(path.join(tmpDir, 'DOCS.md'), '# Custom DOCS', 'utf-8');
    mockGetDiff.mockReturnValue('diff output');
    process.chdir(tmpDir);

    await diffCommand({ output: 'DOCS.md' });

    expect(mockGetDiff).toHaveBeenCalledWith('# Custom DOCS', '# New README');
  });

  it('should abort when the source README is not valid UTF-8', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), Buffer.from([0xb0, 0xa1, 0xff]));
    process.chdir(tmpDir);

    await expect(diffCommand({})).rejects.toThrow(/UTF-8/);
  });

  it('should report no diff when merged content equals the existing file', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Same', 'utf-8');
    mockGenerateReadme.mockResolvedValue('# Same');
    process.chdir(tmpDir);

    await diffCommand({ exitCode: true });

    expect(mockGetDiff).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(0);
    const allOutput = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(allOutput).toContain('无差异');
  });

  it('should set exit code 1 when differences are detected', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Old', 'utf-8');
    mockGenerateReadme.mockResolvedValue('# New README');
    mockGetDiff.mockReturnValue('diff');
    process.chdir(tmpDir);

    await diffCommand({ exitCode: true });

    expect(process.exitCode).toBe(1);
  });

  it('should set exit code 1 when the source file is missing', async () => {
    process.chdir(tmpDir);

    await diffCommand({ exitCode: true });

    expect(process.exitCode).toBe(1);
  });

  it('should diff the merged result when README has DocWeaver blocks', async () => {
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Old README', 'utf-8');
    mockHasDocWeaverBlocks.mockReturnValue(true);
    mockMergeUpdate.mockReturnValue('# Merged README');
    mockGetDiff.mockReturnValue('merged diff');
    process.chdir(tmpDir);

    await diffCommand({});

    expect(mockMergeUpdate).toHaveBeenCalledWith('# Old README', '# New README');
    expect(mockGetDiff).toHaveBeenCalledWith('# Old README', '# Merged README');
  });
});
