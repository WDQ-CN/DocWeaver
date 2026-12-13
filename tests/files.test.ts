import path from 'path';
import fs from 'fs-extra';
import { isLockfile, readUtf8Text, decodeUtf8 } from '../src/utils/files';

describe('isLockfile', () => {
  it('should detect common lockfiles', () => {
    expect(isLockfile('package-lock.json')).toBe(true);
    expect(isLockfile('pnpm-lock.yaml')).toBe(true);
    expect(isLockfile('sub/dir/yarn.lock')).toBe(true);
    expect(isLockfile('bun.lockb')).toBe(true);
    expect(isLockfile('go.sum')).toBe(true);
    expect(isLockfile('Cargo.lock')).toBe(true);
  });

  it('should detect lockfiles from other ecosystems', () => {
    expect(isLockfile('Pipfile.lock')).toBe(true);
    expect(isLockfile('uv.lock')).toBe(true);
    expect(isLockfile('terraform.lock.hcl')).toBe(true);
    expect(isLockfile('deno.lock')).toBe(true);
    expect(isLockfile('pubspec.lock')).toBe(true);
    expect(isLockfile('Package.resolved')).toBe(true);
    expect(isLockfile('gradle.lockfile')).toBe(true);
    expect(isLockfile('Podfile.lock')).toBe(true);
    expect(isLockfile('flake.lock')).toBe(true);
  });

  it('should be case-insensitive and ignore non-lockfiles', () => {
    expect(isLockfile('YARN.LOCK')).toBe(true);
    expect(isLockfile('src\\yarn.lock')).toBe(true);
    expect(isLockfile('src/index.ts')).toBe(false);
    expect(isLockfile('lock.json')).toBe(false);
    expect(isLockfile('')).toBe(false);
    expect(isLockfile('some/dir/')).toBe(false);
  });
});

describe('decodeUtf8', () => {
  it('should decode UTF-8 and strip BOM', () => {
    expect(decodeUtf8(Buffer.from('\uFEFFhello'))).toBe('hello');
  });

  it('should return null for invalid UTF-8', () => {
    expect(decodeUtf8(Buffer.from([0xb0, 0xa1, 0xff]))).toBeNull();
  });

  it('should return null for content containing NUL bytes', () => {
    expect(decodeUtf8(Buffer.from([0x68, 0x00, 0x69]))).toBeNull();
  });
});

describe('readUtf8Text', () => {
  const tmpDir = path.join(__dirname, 'fixtures', 'utf8-read-test');

  afterEach(() => {
    fs.removeSync(tmpDir);
  });

  it('should read UTF-8 text and strip BOM', () => {
    fs.ensureDirSync(tmpDir);
    const filePath = path.join(tmpDir, 'a.txt');
    fs.writeFileSync(filePath, '\uFEFFhello', 'utf-8');
    expect(readUtf8Text(filePath)).toBe('hello');
  });

  it('should reject non-UTF-8 files', () => {
    fs.ensureDirSync(tmpDir);
    const filePath = path.join(tmpDir, 'gbk.txt');
    fs.writeFileSync(filePath, Buffer.from([0xb0, 0xa1, 0xff]));
    expect(() => readUtf8Text(filePath)).toThrow(/UTF-8/);
  });
});
