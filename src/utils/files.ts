import fs from 'fs-extra';
import { isUtf8 } from 'buffer';

const LOCKFILE_NAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
  'cargo.lock',
  'go.sum',
  'poetry.lock',
  'pipfile.lock',
  'uv.lock',
  'pdm.lock',
  'gemfile.lock',
  'composer.lock',
  'deno.lock',
  'pubspec.lock',
  'mix.lock',
  'package.resolved',
  'gradle.lockfile',
  'podfile.lock',
  'flake.lock',
  'terraform.lock.hcl',
]);

export function isLockfile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  const basename = (normalized.split('/').pop() || normalized).toLowerCase();
  return LOCKFILE_NAMES.has(basename);
}

export function decodeUtf8(raw: Buffer): string | null {
  if (raw.includes(0) || !isUtf8(raw)) return null;
  return raw.toString('utf-8').replace(/^\uFEFF/, '');
}

export function readUtf8Text(filePath: string): string {
  const text = decodeUtf8(fs.readFileSync(filePath));
  if (text === null) {
    throw new Error(`文件不是有效的 UTF-8 编码: ${filePath}`);
  }
  return text;
}
