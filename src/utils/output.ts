import path from 'path';
import fs from 'fs-extra';
import { readUtf8Text } from './files';

export function getDocweaverAltPath(outputPath: string): string {
  const ext = path.extname(outputPath);
  return ext ? `${outputPath.slice(0, -ext.length)}.docweaver${ext}` : `${outputPath}.docweaver.md`;
}

export function assertFileTarget(filePath: string, displayPath: string): void {
  if (!fs.existsSync(filePath)) return;
  if (fs.statSync(filePath).isDirectory()) {
    throw new Error(`路径是目录，请指定文件路径: ${displayPath}`);
  }
}

// 扫描上下文需排除生成目标本身及其 .docweaver 变体，避免文档自引用；
// 统一转换为相对 cwd 的路径，absolute 与 ./ 前缀的 --output 也能正确命中
export function getExcludedOutputPaths(cwd: string, outputPath: string): string[] {
  const relative = path.relative(cwd, path.resolve(cwd, outputPath)).replace(/\\/g, '/');
  return [relative, getDocweaverAltPath(relative)];
}

export function resolveOutputTarget(
  cwd: string,
  outputPath: string,
): { fullPath: string; oldContent: string } {
  const fullPath = path.join(cwd, outputPath);
  assertFileTarget(fullPath, outputPath);
  const oldContent = fs.existsSync(fullPath) ? readUtf8Text(fullPath) : '';
  return { fullPath, oldContent };
}
