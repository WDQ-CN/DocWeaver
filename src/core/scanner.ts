import fs from 'fs-extra';
import { Dirent } from 'fs';
import path from 'path';
import ignore from 'ignore';
import { isBlacklisted } from '../security/blacklist';
import { isLockfile, decodeUtf8 } from '../utils/files';
import { ScanFileItem } from '../types/context';
import { SCANNER } from '../config';

const {
  MAX_FILES_PER_DIR,
  MAX_FILE_LINES,
  HALF_LINES,
  MAX_FILE_SIZE,
  MAX_DEPTH,
  MAX_CONTENT_FILES,
  MAX_TREE_LINES,
} = SCANNER;

const CASE_INSENSITIVE_FS = process.platform === 'win32' || process.platform === 'darwin';

// 二进制文件不读取内容（仍保留目录树），避免乱码与无效 Token 消耗
const SKIP_CONTENT_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.svg',
  '.webp',
  '.bmp',
  '.ico',
  '.tiff',
  '.psd',
  '.ai',
  '.sketch',
  '.fig',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.zip',
  '.tar',
  '.gz',
  '.tgz',
  '.rar',
  '.7z',
  '.bz2',
  '.xz',
  '.mp3',
  '.wav',
  '.flac',
  '.ogg',
  '.mp4',
  '.avi',
  '.mov',
  '.webm',
  '.mkv',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.bin',
  '.wasm',
  '.o',
  '.a',
  '.class',
  '.jar',
  '.war',
  '.ear',
  '.apk',
  '.aab',
  '.deb',
  '.rpm',
  '.dmg',
  '.iso',
  '.img',
  '.avif',
  '.heic',
  '.heif',
  '.parquet',
  '.onnx',
  '.pt',
  '.pth',
  '.h5',
  '.hdf5',
  '.pkl',
  '.pickle',
  '.map',
  '.snap',
]);

function shouldSkipContent(fileName: string): boolean {
  return (
    SKIP_CONTENT_EXTENSIONS.has(path.extname(fileName.toLowerCase())) ||
    /\.min\.(?:js|mjs|cjs|css)$/i.test(fileName)
  );
}

function isRootReadme(relativePath: string): boolean {
  // 根目录 README 及其命名变体（README.en.md / README.zh-CN.md 等）都是生成目标，避免自引用
  return /^readme(?:[.-][^/]+)*\.md$/i.test(relativePath);
}

type Ignore = ReturnType<typeof ignore>;

interface IgnoreRule {
  base: string;
  ig: Ignore;
  // 祖先仓库忽略规则需按“相对仓库根”的路径测试
  prefix?: string;
}

const DEFAULT_IGNORES = [
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  '.bzr',
  '_darcs',
  'dist',
  'build',
  '.next',
  'coverage',
  'htmlcov',
  '.coverage',
  '__pycache__',
  '.venv',
  '.venv*',
  'venv',
  '.tox',
  '.mypy_cache',
  '.pytest_cache',
  'target',
  'vendor',
  '.idea',
  '.vscode',
  '.turbo',
  '.cache',
  '.parcel-cache',
  '.svelte-kit',
  '.nuxt',
  '.output',
  '.vercel',
  '.serverless',
  '.angular',
  '.gradle',
  '.yarn',
  '.pnpm-store',
  '.dart_tool',
  '.pub-cache',
  '.terraform',
  '_build',
  'deps',
  '.stack-work',
  'dist-newstyle',
  'elm-stuff',
  '_opam',
  '.history',
  '.sass-cache',
  '.eslintcache',
  '.stylelintcache',
  '.nyc_output',
  '.expo',
  '.pnp.cjs',
  '.pnp.loader.mjs',
  '.DS_Store',
  'Thumbs.db',
  'desktop.ini',
  'storybook-static',
  'Pods',
  'DerivedData',
];

// Windows/macOS 上路径会被小写化后再匹配，忽略规则需同步小写
const defaultIgnore = ignore().add(
  CASE_INSENSITIVE_FS ? DEFAULT_IGNORES.map((entry) => entry.toLowerCase()) : DEFAULT_IGNORES,
);

const LANGUAGE_MAP: Record<string, string> = {
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.json': 'json',
  '.md': 'markdown',
  '.mdx': 'markdown',
  '.py': 'python',
  '.go': 'go',
  '.rs': 'rust',
  '.java': 'java',
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.c': 'c',
  '.h': 'c',
  '.cc': 'cpp',
  '.cpp': 'cpp',
  '.cxx': 'cpp',
  '.hpp': 'cpp',
  '.cs': 'csharp',
  '.rb': 'ruby',
  '.php': 'php',
  '.swift': 'swift',
  '.dart': 'dart',
  '.scala': 'scala',
  '.lua': 'lua',
  '.ex': 'elixir',
  '.exs': 'elixir',
  '.erl': 'erlang',
  '.hrl': 'erlang',
  '.hs': 'haskell',
  '.clj': 'clojure',
  '.fs': 'fsharp',
  '.zig': 'zig',
  '.r': 'r',
  '.jl': 'julia',
  '.sol': 'solidity',
  '.vue': 'vue',
  '.svelte': 'svelte',
  '.astro': 'astro',
  '.css': 'css',
  '.scss': 'scss',
  '.less': 'less',
  '.html': 'html',
  '.hbs': 'handlebars',
  '.ejs': 'ejs',
  '.erb': 'erb',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.toml': 'toml',
  '.xml': 'xml',
  '.sql': 'sql',
  '.graphql': 'graphql',
  '.gql': 'graphql',
  '.proto': 'protobuf',
  '.tf': 'hcl',
  '.gradle': 'groovy',
  '.properties': 'properties',
  '.sh': 'shell',
  '.bash': 'shell',
  '.dockerfile': 'dockerfile',
};

function normalizeIgnoreText(content: string): string {
  const text = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  return CASE_INSENSITIVE_FS ? text.toLowerCase() : text;
}

function readIgnoreText(filePath: string): string | null {
  try {
    return normalizeIgnoreText(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return null;
  }
}

function loadIgnoreFiles(dir: string, names: string[]): Ignore | null {
  const patterns = names
    .map((name) => readIgnoreText(path.join(dir, name)))
    .filter((text): text is string => text !== null);
  return patterns.length === 0 ? null : ignore().add(patterns.join('\n'));
}

function loadGitignore(dir: string): Ignore | null {
  return loadIgnoreFiles(dir, ['.gitignore', '.ignore']);
}

// .git/info/exclude 仅存在于仓库根目录，嵌套目录只需读取 .gitignore/.ignore
function loadRootIgnore(dir: string): Ignore | null {
  return loadIgnoreFiles(dir, ['.gitignore', '.ignore', path.join('.git', 'info', 'exclude')]);
}

function findGitRoot(start: string): string | null {
  let current = path.resolve(start);
  const { root } = path.parse(current);
  for (;;) {
    if (fs.existsSync(path.join(current, '.git'))) return current;
    if (current === root) return null;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

// 在仓库子目录运行时，继承祖先目录的 .gitignore 与 .git/info/exclude
function loadAncestorIgnore(dir: string): IgnoreRule | null {
  const resolved = path.resolve(dir);
  const gitRoot = findGitRoot(resolved);
  if (!gitRoot || gitRoot === resolved) return null;

  const ig = loadIgnoreFiles(gitRoot, [
    '.gitignore',
    '.ignore',
    path.join('.git', 'info', 'exclude'),
  ]);
  if (!ig) return null;
  const prefix = path.relative(gitRoot, resolved).replace(/\\/g, '/');
  return prefix ? { base: '', ig, prefix } : null;
}

function withLocalGitignore(
  rules: IgnoreRule[],
  dir: string,
  relativeDir: string,
  entries?: Dirent[],
): IgnoreRule[] {
  const hasLocalIgnore =
    !entries ||
    entries.some(
      (entry) =>
        entry.isFile() &&
        (entry.name.toLowerCase() === '.gitignore' || entry.name.toLowerCase() === '.ignore'),
    );
  if (!hasLocalIgnore) return rules;
  const local = loadGitignore(dir);
  return local ? [...rules, { base: relativeDir, ig: local }] : rules;
}

function getLanguage(filePath: string): string {
  const basename = path.basename(filePath).toLowerCase();
  if (basename === 'dockerfile') return 'dockerfile';
  return LANGUAGE_MAP[path.extname(basename)] || 'text';
}

function truncateContent(content: string): string {
  const lines = content.split('\n');
  if (lines.length <= MAX_FILE_LINES) return content;
  const first = lines.slice(0, HALF_LINES).join('\n');
  const last = lines.slice(-HALF_LINES).join('\n');
  return first + '\n\n// ... truncated ...\n\n' + last;
}

const MANIFEST_NAMES = new Set([
  'package.json',
  'go.mod',
  'cargo.toml',
  'pyproject.toml',
  'requirements.txt',
  'pipfile',
  'setup.cfg',
  'setup.py',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'composer.json',
  'pubspec.yaml',
]);

function shouldTruncate(fileName: string): boolean {
  return !MANIFEST_NAMES.has(path.basename(fileName).toLowerCase());
}

interface IgnoreTestResult {
  ignored: boolean;
  unignored: boolean;
}

function testIgnore(ig: Ignore, relativePath: string, isDirectory: boolean): IgnoreTestResult {
  const result = ig.test(relativePath);
  let ignored = result.ignored;
  let unignored = result.unignored;

  // `.gitignore` 中 `dir/` 形式只匹配目录本身，需要补斜杠探测
  if (isDirectory) {
    const dirResult = ig.test(relativePath + '/');
    if (dirResult.ignored) {
      ignored = true;
      unignored = false;
    } else if (dirResult.unignored) {
      ignored = false;
      unignored = true;
    }
  }

  return { ignored, unignored };
}

function isGitignored(relativePath: string, rules: IgnoreRule[], isDirectory: boolean): boolean {
  const defaultPath = CASE_INSENSITIVE_FS ? relativePath.toLowerCase() : relativePath;
  if (defaultIgnore.test(defaultPath).ignored) return true;
  if (isDirectory && defaultIgnore.test(defaultPath + '/').ignored) return true;

  let ignored = false;
  for (const rule of rules) {
    const targetPath = rule.prefix ? `${rule.prefix}/${relativePath}` : relativePath;
    const scopedPath = rule.base ? targetPath.slice(rule.base.length + 1) : targetPath;
    if (!scopedPath) continue;
    const testPath = CASE_INSENSITIVE_FS ? scopedPath.toLowerCase() : scopedPath;

    const result = testIgnore(rule.ig, testPath, isDirectory);
    if (result.ignored) ignored = true;
    else if (result.unignored) ignored = false;
  }
  return ignored;
}

function isIgnored(relativePath: string, rules: IgnoreRule[], isDirectory = false): boolean {
  return isGitignored(relativePath, rules, isDirectory) || isBlacklisted(relativePath);
}

function shouldSkip(relativePath: string, rules: IgnoreRule[], isDirectory = false): boolean {
  if (isGitignored(relativePath, rules, isDirectory)) return true;
  if (isBlacklisted(relativePath)) {
    console.log(`⚠️ 已跳过敏感路径: ${relativePath}`);
    return true;
  }
  return false;
}

interface ScanEntry {
  entry: Dirent;
  fullPath: string;
  relativePath: string;
}

interface ScanState {
  contentFiles: number;
  maxContentFiles: number;
  warned: boolean;
  depthWarned: boolean;
  realRootPath: string;
  treeLineCount: number;
  maxTreeLines: number;
  treeWarned: boolean;
  seenSymlinkTargets: Set<string>;
}

function addTreeLines(target: string[], lines: string[], state: ScanState): void {
  for (const line of lines) {
    if (state.treeLineCount >= state.maxTreeLines) {
      if (!state.treeWarned) {
        console.log(`⚠️ 目录树超过 ${state.maxTreeLines} 行，后续树条目已省略`);
        state.treeWarned = true;
      }
      return;
    }
    target.push(line);
    state.treeLineCount++;
  }
}

function traverse(
  dir: string,
  rules: IgnoreRule[],
  rootDir: string,
  depth: number,
  state: ScanState,
  preReadEntries?: Dirent[],
  excluded?: Set<string>,
): { tree: string; snippets: ScanFileItem[] } {
  if (depth >= MAX_DEPTH) {
    if (!state.depthWarned) {
      console.log(`⚠️ 目录层级超过 ${MAX_DEPTH}，更深层内容已跳过`);
      state.depthWarned = true;
    }
    return { tree: '', snippets: [] };
  }
  const entries = preReadEntries ?? (fs.readdirSync(dir, { withFileTypes: true }) as Dirent[]);
  const files: ScanEntry[] = [];
  const dirs: ScanEntry[] = [];

  // 排序保证目录树与上下文在不同平台/文件系统下稳定
  for (const entry of [...entries].sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  )) {
    const fullPath = path.join(dir, entry.name);
    const relativePath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
    if (excluded?.has(normalizeExcludePath(relativePath))) continue;
    const isDir = entry.isDirectory();
    if (shouldSkip(relativePath, rules, isDir)) continue;

    if (isDir) {
      dirs.push({ entry, fullPath, relativePath });
    } else if (entry.isFile()) {
      files.push({ entry, fullPath, relativePath });
    } else if (entry.isSymbolicLink()) {
      // 仅跟进指向仓库内部普通文件的链接；目录链接与越界链接跳过
      try {
        if (!fs.statSync(fullPath).isFile()) continue;
        const realPath = fs.realpathSync(fullPath);
        const root = state.realRootPath;
        if (realPath !== root && !realPath.startsWith(root + path.sep)) continue;

        const realRelative = path.relative(rootDir, realPath).replace(/\\/g, '/');
        if (
          excluded?.has(normalizeExcludePath(realRelative)) ||
          isRootReadme(realRelative) ||
          shouldSkipContent(path.posix.basename(realRelative)) ||
          isLockfile(realRelative) ||
          isBlacklisted(realRelative) ||
          isGitignored(realRelative, rules, false)
        ) {
          continue;
        }
        // 多个符号链接指向同一文件时只收录一次
        if (state.seenSymlinkTargets.has(realRelative)) continue;
        state.seenSymlinkTargets.add(realRelative);
        files.push({ entry, fullPath, relativePath });
      } catch {
        // 失效链接忽略
      }
    }
  }

  const treeLines: string[] = [];
  const indent = '  '.repeat(depth);
  const snippets: ScanFileItem[] = [];

  // Process files: build tree lines + read content
  for (const { entry, fullPath, relativePath } of files) {
    addTreeLines(treeLines, [`${indent}${path.posix.basename(relativePath)}`], state);

    // 根目录 README 是生成目标本身，不参与上下文分析，避免自引用
    if (isRootReadme(relativePath) || shouldSkipContent(entry.name)) continue;

    // 锁文件仅用于识别包管理器，不读取正文，避免超大内容进入脱敏/裁剪
    if (isLockfile(relativePath)) {
      snippets.push({ path: relativePath, content: '', language: 'text' });
      continue;
    }

    if (state.contentFiles >= state.maxContentFiles) {
      if (!state.warned) {
        console.log(`⚠️ 文件数量超过 ${state.maxContentFiles}，后续文件仅保留目录树`);
        state.warned = true;
      }
      continue;
    }
    state.contentFiles++;

    try {
      const stat = fs.statSync(fullPath);
      if (stat.size > MAX_FILE_SIZE) {
        const sizeMB = (stat.size / (1024 * 1024)).toFixed(1);
        console.log(`⚠️ 已跳过大型文件 (${sizeMB}MB): ${relativePath}`);
        continue;
      }
      const raw = fs.readFileSync(fullPath);
      // 扩展名未知但包含 NUL 或非法 UTF-8 的文件视为二进制/非文本，避免乱码进入上下文
      const text = decodeUtf8(raw);
      if (text === null) continue;
      const content = shouldTruncate(relativePath) ? truncateContent(text) : text;
      snippets.push({
        path: relativePath,
        content,
        language: getLanguage(relativePath),
      });
    } catch {
      // skip binary / unreadable files
    }
  }

  // Process directories
  for (const { entry, fullPath, relativePath } of dirs) {
    let subEntries: Dirent[];
    try {
      subEntries = fs.readdirSync(fullPath, { withFileTypes: true }) as Dirent[];
    } catch {
      // 无法读取的目录直接跳过，避免中断整个扫描
      continue;
    }

    const childRules = withLocalGitignore(rules, fullPath, relativePath, subEntries);
    let subFileCount = 0;
    for (const subEntry of subEntries) {
      if (!subEntry.isFile()) continue;
      const subRelative = path.posix.join(relativePath, subEntry.name);
      if (!isIgnored(subRelative, childRules)) subFileCount++;
    }

    const collapsed = subFileCount > MAX_FILES_PER_DIR;
    const linesBeforeChild = state.treeLineCount;
    const warnedBeforeChild = state.treeWarned;
    const result = traverse(fullPath, childRules, rootDir, depth + 1, state, subEntries, excluded);
    if (collapsed) {
      // 折叠目录不展示子树，回收递归期间占用的树行预算与告警状态
      state.treeLineCount = linesBeforeChild;
      state.treeWarned = warnedBeforeChild;
      addTreeLines(treeLines, [`${indent}${entry.name}/... (${subFileCount} files)`], state);
    } else {
      addTreeLines(treeLines, [`${indent}${entry.name}/`], state);
      // 子树的每一行已在递归内计数，此处直接拼接避免重复计数
      if (result.tree) treeLines.push(result.tree.trimEnd());
    }
    snippets.push(...result.snippets);
  }

  return { tree: treeLines.length > 0 ? treeLines.join('\n') + '\n' : '', snippets };
}

export interface ScanOptions {
  excludePaths?: string[];
  maxContentFiles?: number;
  maxTreeLines?: number;
}

function normalizeExcludePath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/').replace(/^\.\//, '');
  return CASE_INSENSITIVE_FS ? normalized.toLowerCase() : normalized;
}

function buildExcludeSet(paths: string[] | undefined): Set<string> | undefined {
  if (!paths || paths.length === 0) return undefined;
  return new Set(paths.map(normalizeExcludePath));
}

export function scanProject(
  dir: string,
  options: ScanOptions = {},
): { snippets: ScanFileItem[]; tree: string } {
  const rootIgnore = loadRootIgnore(dir);
  const rules: IgnoreRule[] = [];
  const ancestorRule = loadAncestorIgnore(dir);
  if (ancestorRule) rules.push(ancestorRule);
  if (rootIgnore) rules.push({ base: '', ig: rootIgnore });
  let realRootPath: string;
  try {
    realRootPath = fs.realpathSync(dir);
  } catch {
    realRootPath = path.resolve(dir);
  }
  const state: ScanState = {
    contentFiles: 0,
    maxContentFiles: options.maxContentFiles ?? MAX_CONTENT_FILES,
    warned: false,
    depthWarned: false,
    realRootPath,
    treeLineCount: 0,
    maxTreeLines: options.maxTreeLines ?? MAX_TREE_LINES,
    treeWarned: false,
    seenSymlinkTargets: new Set<string>(),
  };
  return traverse(dir, rules, dir, 0, state, undefined, buildExcludeSet(options.excludePaths));
}

export function scanDir(dir: string, options: ScanOptions = {}): ScanFileItem[] {
  return scanProject(dir, options).snippets;
}

export function buildTree(dir: string, options: ScanOptions = {}): string {
  return scanProject(dir, options).tree;
}
