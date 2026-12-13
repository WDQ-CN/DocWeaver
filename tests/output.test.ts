import path from 'path';
import fs from 'fs-extra';
import {
  getDocweaverAltPath,
  assertFileTarget,
  getExcludedOutputPaths,
  resolveOutputTarget,
} from '../src/utils/output';

const tmpDir = path.join(__dirname, 'fixtures', 'output-test');

afterEach(() => {
  fs.removeSync(tmpDir);
});

describe('getDocweaverAltPath', () => {
  it('should insert .docweaver before the extension', () => {
    expect(getDocweaverAltPath('README.md')).toBe('README.docweaver.md');
    expect(getDocweaverAltPath('guide.zh.md')).toBe('guide.zh.docweaver.md');
  });

  it('should keep directory prefixes', () => {
    expect(getDocweaverAltPath('docs/README.md')).toBe('docs/README.docweaver.md');
  });

  it('should fall back to .docweaver.md when there is no extension', () => {
    expect(getDocweaverAltPath('README')).toBe('README.docweaver.md');
  });
});

describe('assertFileTarget', () => {
  it('should allow missing files and existing files', () => {
    fs.ensureDirSync(tmpDir);
    expect(() => assertFileTarget(path.join(tmpDir, 'missing.md'), 'missing.md')).not.toThrow();

    const file = path.join(tmpDir, 'README.md');
    fs.writeFileSync(file, '# doc');
    expect(() => assertFileTarget(file, 'README.md')).not.toThrow();
  });

  it('should reject directories', () => {
    const dir = path.join(tmpDir, 'docs');
    fs.ensureDirSync(dir);
    expect(() => assertFileTarget(dir, 'docs')).toThrow(/目录/);
  });
});

describe('getExcludedOutputPaths', () => {
  const cwd = path.resolve(__dirname, '..');

  it('should exclude the target and its .docweaver variant', () => {
    expect(getExcludedOutputPaths(cwd, 'docs/README.md')).toEqual([
      'docs/README.md',
      'docs/README.docweaver.md',
    ]);
  });

  it('should normalize absolute and ./ prefixed paths to cwd-relative', () => {
    const abs = path.join(cwd, 'docs', 'README.md');
    expect(getExcludedOutputPaths(cwd, abs)).toEqual([
      'docs/README.md',
      'docs/README.docweaver.md',
    ]);
    expect(getExcludedOutputPaths(cwd, './README.md')).toEqual([
      'README.md',
      'README.docweaver.md',
    ]);
  });
});

describe('resolveOutputTarget', () => {
  it('should return an empty string when the target does not exist', () => {
    const result = resolveOutputTarget(tmpDir, 'README.md');
    expect(result.fullPath).toBe(path.join(tmpDir, 'README.md'));
    expect(result.oldContent).toBe('');
  });

  it('should read existing UTF-8 content', () => {
    fs.ensureDirSync(tmpDir);
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# 标题\r\n内容');
    const result = resolveOutputTarget(tmpDir, 'README.md');
    expect(result.oldContent).toBe('# 标题\r\n内容');
  });

  it('should reject directories and non-UTF-8 files', () => {
    fs.ensureDirSync(path.join(tmpDir, 'docs'));
    expect(() => resolveOutputTarget(tmpDir, 'docs')).toThrow(/目录/);

    fs.writeFileSync(path.join(tmpDir, 'binary.md'), Buffer.from([0xff, 0xfe, 0x00]));
    expect(() => resolveOutputTarget(tmpDir, 'binary.md')).toThrow(/UTF-8/);
  });
});
