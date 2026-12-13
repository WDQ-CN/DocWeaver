import path from 'path';
import fs from 'fs-extra';
import { scanDir, scanProject, buildTree } from '../src/core/scanner';
import { parseAllMetadata } from '../src/core/parser';
import { SCANNER } from '../src/config';

const FIXTURES = path.resolve(process.cwd(), 'tests/fixtures/mock-project');

describe('scanner', () => {
  it('should scan directory and return file items', () => {
    const files = scanDir(FIXTURES);
    const paths = files.map((f) => f.path);

    expect(paths.length).toBeGreaterThan(0);
    expect(paths).toContain('package.json');
    expect(paths).toContain('src/index.ts');
    expect(paths).toContain('src/large-file.ts');
  });

  it('should filter blacklisted files', () => {
    const files = scanDir(FIXTURES);
    const paths = files.map((f) => f.path);

    // .env and key.pem should be filtered
    expect(paths.some((p) => p.includes('.env'))).toBe(false);
    expect(paths.some((p) => p.includes('key.pem'))).toBe(false);
  });

  it('should truncate files > 100 lines', () => {
    const files = scanDir(FIXTURES);
    const largeFile = files.find((f) => f.path === 'src/large-file.ts');

    expect(largeFile).toBeDefined();
    // The truncated content should be less than the original but > 0
    expect(largeFile!.content).toContain('truncated');
    // First 50 lines should contain imports
    expect(largeFile!.content).toContain('import');
    // Last 50 lines should contain exports
    expect(largeFile!.content).toContain('export function finalExport');
  });

  it('should include component files (collapsed dir)', () => {
    const files = scanDir(FIXTURES);
    const components = files.filter((f) => f.path.startsWith('src/components/'));
    expect(components.length).toBe(25);
  });

  it('should skip common cache and OS metadata files by default', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/default-ignore-test');
    fs.removeSync(tmpDir);
    fs.ensureDirSync(path.join(tmpDir, 'storybook-static'));
    fs.ensureDirSync(path.join(tmpDir, 'src'));
    fs.ensureDirSync(path.join(tmpDir, '.hg'));
    fs.ensureDirSync(path.join(tmpDir, 'htmlcov'));
    fs.ensureDirSync(path.join(tmpDir, '.venv311'));
    fs.ensureDirSync(path.join(tmpDir, '_build'));
    fs.ensureDirSync(path.join(tmpDir, 'deps', 'pkg'));
    fs.writeFileSync(path.join(tmpDir, '.eslintcache'), '{}');
    fs.writeFileSync(path.join(tmpDir, '.DS_Store'), 'x');
    fs.writeFileSync(path.join(tmpDir, '.coverage'), 'x');
    fs.writeFileSync(path.join(tmpDir, '.pnp.cjs'), 'generated');
    fs.writeFileSync(path.join(tmpDir, 'storybook-static', 'app.js'), 'built');
    fs.writeFileSync(path.join(tmpDir, '.hg', 'store'), 'vcs');
    fs.writeFileSync(path.join(tmpDir, 'htmlcov', 'index.html'), 'coverage');
    fs.writeFileSync(path.join(tmpDir, '.venv311', 'pyvenv.cfg'), 'home = /usr/bin');
    fs.writeFileSync(path.join(tmpDir, '_build', 'app.beam'), 'beam');
    fs.writeFileSync(path.join(tmpDir, 'deps', 'pkg', 'index.js'), 'dep');
    fs.writeFileSync(path.join(tmpDir, 'src', 'index.ts'), 'export {}');

    const paths = scanProject(tmpDir).snippets.map((f) => f.path);
    expect(paths).toContain('src/index.ts');
    expect(paths).not.toContain('.eslintcache');
    expect(paths).not.toContain('.DS_Store');
    expect(paths).not.toContain('.coverage');
    expect(paths).not.toContain('.pnp.cjs');
    expect(paths).not.toContain('storybook-static/app.js');
    expect(paths).not.toContain('.hg/store');
    expect(paths).not.toContain('htmlcov/index.html');
    expect(paths).not.toContain('.venv311/pyvenv.cfg');
    expect(paths).not.toContain('_build/app.beam');
    expect(paths).not.toContain('deps/pkg/index.js');

    fs.removeSync(tmpDir);
  });

  it('should apply case-sensitive default ignores on any platform', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/default-ignore-case-test');
    fs.removeSync(tmpDir);
    fs.ensureDirSync(path.join(tmpDir, 'Pods'));
    fs.ensureDirSync(path.join(tmpDir, 'DerivedData'));
    fs.ensureDirSync(path.join(tmpDir, 'src'));
    fs.writeFileSync(path.join(tmpDir, 'Pods', 'Secret.m'), 'secret');
    fs.writeFileSync(path.join(tmpDir, 'DerivedData', 'Build.log'), 'log');
    fs.writeFileSync(path.join(tmpDir, 'src', 'index.ts'), 'export {}');

    const paths = scanProject(tmpDir).snippets.map((f) => f.path);
    expect(paths).toContain('src/index.ts');
    expect(paths).not.toContain('Pods/Secret.m');
    expect(paths).not.toContain('DerivedData/Build.log');

    fs.removeSync(tmpDir);
  });

  it('should reclaim tree budget from collapsed child directories', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/collapsed-tree-budget-test');
    fs.removeSync(tmpDir);
    fs.ensureDirSync(path.join(tmpDir, 'a'));
    fs.writeFileSync(path.join(tmpDir, 'z.ts'), 'export {}');
    for (let i = 0; i < 25; i++) {
      fs.writeFileSync(path.join(tmpDir, 'a', `f${i}.ts`), 'export {}');
    }

    const result = scanProject(tmpDir, { maxTreeLines: 3 });
    expect(result.tree).toContain('a/... (25 files)');
    expect(result.snippets).toHaveLength(26);

    fs.removeSync(tmpDir);
  });

  it('should not truncate Pipfile manifests', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/pipfile-manifest-test');
    fs.removeSync(tmpDir);
    fs.ensureDirSync(tmpDir);
    const lines = ['[packages]'];
    for (let i = 0; i < 200; i++) {
      lines.push(i === 100 ? 'middle-marker = "*"' : `pkg${i} = "*"`);
    }
    fs.writeFileSync(path.join(tmpDir, 'Pipfile'), lines.join('\n'));

    const item = scanProject(tmpDir).snippets.find((f) => f.path === 'Pipfile');
    expect(item?.content).toContain('middle-marker');

    fs.removeSync(tmpDir);
  });

  it('should not truncate setup.py manifests', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/setup-py-manifest-test');
    fs.removeSync(tmpDir);
    fs.ensureDirSync(tmpDir);
    const lines = ['from setuptools import setup', 'setup('];
    for (let i = 0; i < 200; i++) {
      lines.push(i === 100 ? '    middle_marker="yes",' : `    pkg${i}="*",`);
    }
    lines.push(')');
    fs.writeFileSync(path.join(tmpDir, 'setup.py'), lines.join('\n'));

    const item = scanProject(tmpDir).snippets.find((f) => f.path === 'setup.py');
    expect(item?.content).toContain('middle_marker');

    fs.removeSync(tmpDir);
  });

  it('should label additional source languages', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/language-label-test');
    fs.removeSync(tmpDir);
    fs.ensureDirSync(path.join(tmpDir, 'lib'));
    fs.writeFileSync(path.join(tmpDir, 'lib', 'app.ex'), 'defmodule App do\nend\n');
    fs.writeFileSync(path.join(tmpDir, 'lib', 'main.zig'), 'pub fn main() void {}\n');

    const files = scanProject(tmpDir).snippets;
    expect(files.find((f) => f.path === 'lib/app.ex')?.language).toBe('elixir');
    expect(files.find((f) => f.path === 'lib/main.zig')?.language).toBe('zig');

    fs.removeSync(tmpDir);
  });

  it('should keep SVG files in the tree without reading their content', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/svg-content-test');
    fs.removeSync(tmpDir);
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'logo.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    );
    fs.writeFileSync(path.join(tmpDir, 'index.ts'), 'export {}');

    const result = scanProject(tmpDir);
    expect(result.tree).toContain('logo.svg');
    expect(result.snippets.map((f) => f.path)).not.toContain('logo.svg');

    fs.removeSync(tmpDir);
  });
});

describe('buildTree', () => {
  it('should return a tree string', () => {
    const tree = buildTree(FIXTURES);
    expect(tree).toContain('package.json');
    expect(tree).toContain('src/');
  });

  it('should render nested directories hierarchically', () => {
    const tree = buildTree(FIXTURES);
    expect(tree).toMatch(/^src\/$/m);
    expect(tree).toMatch(/^ {2}index\.ts$/m);
  });

  it('should collapse directories with > 20 files', () => {
    const tree = buildTree(FIXTURES);
    // The components directory has 25 files (>20), so it should be collapsed
    expect(tree).toContain('components/...');
    expect(tree).toContain('files');
  });
});

describe('parser', () => {
  it('should extract metadata from package.json', () => {
    const files = scanDir(FIXTURES);
    const meta = parseAllMetadata(files);

    expect(meta.name).toBe('mock-project');
    expect(meta.version).toBe('1.0.0');
    expect(meta.scripts).toHaveProperty('start');
    expect(meta.scripts).toHaveProperty('build');
    expect(meta.scripts).toHaveProperty('test');
  });

  it('should extract dependency names without versions', () => {
    const files = scanDir(FIXTURES);
    const meta = parseAllMetadata(files);

    expect(meta.dependencies).toContain('express');
    expect(meta.dependencies).toContain('lodash');
    expect(meta.dependencies!.every((d: string) => !d.includes('^'))).toBe(true);
  });

  it('should extract license and node engine version from package.json', () => {
    const meta = parseAllMetadata([
      {
        path: 'package.json',
        content: JSON.stringify({
          name: 'licensed',
          version: '1.0.0',
          license: 'MIT',
          engines: { node: '>=20' },
        }),
        language: 'json',
      },
    ]);
    expect(meta.license).toBe('MIT');
    expect(meta.nodeVersion).toBe('>=20');
  });

  it('should use fallback when no package files found', () => {
    const meta = parseAllMetadata([]);
    expect(meta.name).toBe('待补充');
    expect(meta.version).toBe('0.1.0');
  });

  it('should handle invalid JSON content gracefully', () => {
    const meta = parseAllMetadata([
      {
        path: 'package.json',
        content: 'not valid json {{}',
        language: 'json',
      },
    ]);
    expect(meta.name).toBe('待补充');
  });

  it('should ignore non-string fields in package.json', () => {
    const meta = parseAllMetadata([
      {
        path: 'package.json',
        content: JSON.stringify({
          name: 123,
          version: 456,
          dependencies: 'oops',
          scripts: ['build'],
        }),
        language: 'json',
      },
    ]);
    expect(meta.name).toBe('待补充');
    expect(meta.version).toBe('0.1.0');
    expect(meta.dependencies).toEqual([]);
    expect(meta.scripts).toEqual({});
  });

  it('should keep only string script commands', () => {
    const meta = parseAllMetadata([
      {
        path: 'package.json',
        content: JSON.stringify({
          name: 'scripts-app',
          scripts: { build: 'tsc', broken: 42, start: 'node .' },
        }),
        language: 'json',
      },
    ]);
    expect(meta.scripts).toEqual({ build: 'tsc', start: 'node .' });
  });

  it('should cap the scripts object to avoid oversized metadata', () => {
    const scripts = Object.fromEntries(
      Array.from({ length: 50 }, (_, i) => [`script-${i}`, `run ${i}`]),
    );
    const meta = parseAllMetadata([
      {
        path: 'package.json',
        content: JSON.stringify({ name: 'many-scripts', scripts }),
        language: 'json',
      },
    ]);
    expect(Object.keys(meta.scripts ?? {})).toHaveLength(30);
  });

  it('should merge peer and optional dependencies without duplicates', () => {
    const meta = parseAllMetadata([
      {
        path: 'package.json',
        content: JSON.stringify({
          name: 'deps-app',
          dependencies: { react: '^18.0.0' },
          peerDependencies: { react: '^18.0.0', 'react-dom': '^18.0.0' },
          optionalDependencies: { fsevents: '^2.0.0' },
          devDependencies: { typescript: '^6.0.0' },
        }),
        language: 'json',
      },
    ]);
    expect(meta.dependencies).toEqual(['react', 'react-dom', 'fsevents']);
    expect(meta.devDependencies).toEqual(['typescript']);
  });

  it('should handle package.json without dependencies', () => {
    const meta = parseAllMetadata([
      {
        path: 'package.json',
        content: JSON.stringify({ name: 'bare', version: '0.0.1' }),
        language: 'json',
      },
    ]);
    expect(meta.name).toBe('bare');
    expect(meta.dependencies).toEqual([]);
    expect(meta.devDependencies).toEqual([]);
  });

  it('should cap dependency lists to avoid oversized metadata', () => {
    const deps = Object.fromEntries(
      Array.from({ length: 50 }, (_, i) => [`dep-${i}`, `^${i}.0.0`]),
    );
    const meta = parseAllMetadata([
      {
        path: 'package.json',
        content: JSON.stringify({ name: 'big', version: '1.0.0', dependencies: deps }),
        language: 'json',
      },
    ]);
    expect(meta.dependencies).toHaveLength(30);
  });

  it('should prefer the shallowest package.json regardless of scan order', () => {
    const meta = parseAllMetadata([
      {
        path: 'packages/child/package.json',
        content: JSON.stringify({ name: 'child', version: '1.0.0' }),
        language: 'json',
      },
      {
        path: 'package.json',
        content: JSON.stringify({ name: 'root', version: '2.0.0' }),
        language: 'json',
      },
    ]);
    expect(meta.name).toBe('root');
    expect(meta.version).toBe('2.0.0');
  });
});

describe('scanner protections', () => {
  it('should have MAX_DEPTH configured', () => {
    expect(SCANNER.MAX_DEPTH).toBe(20);
  });

  it('should skip files larger than MAX_FILE_SIZE', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/large-file-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    // 创建一个超过 1MB 的文件
    const bigPath = path.join(tmpDir, 'big.txt');
    fs.writeFileSync(bigPath, 'x'.repeat(SCANNER.MAX_FILE_SIZE + 100));
    fs.writeFileSync(path.join(tmpDir, 'small.txt'), 'hello');

    const files = scanDir(tmpDir);
    const paths = files.map((f) => f.path);

    expect(paths).toContain('small.txt');
    expect(paths).not.toContain('big.txt');

    // 清理
    fs.removeSync(tmpDir);
  });

  it('should skip binary files', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/binary-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    fs.writeFileSync(path.join(tmpDir, 'model.onnx'), Buffer.from([0x00, 0x01]));
    fs.writeFileSync(path.join(tmpDir, 'photo.avif'), Buffer.from([0x00, 0x01]));
    fs.writeFileSync(path.join(tmpDir, 'bundle.js.map'), '{"version":3}');
    fs.writeFileSync(path.join(tmpDir, 'index.ts'), 'export const a = 1;');

    const files = scanDir(tmpDir);
    const paths = files.map((f) => f.path);

    expect(paths).toContain('index.ts');
    expect(paths).not.toContain('logo.png');
    expect(paths).not.toContain('model.onnx');
    expect(paths).not.toContain('photo.avif');
    expect(paths).not.toContain('bundle.js.map');

    fs.removeSync(tmpDir);
  });

  it('should detect languages for common source extensions', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/language-map-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    const files: Record<string, string> = {
      'a.mjs': 'javascript',
      'b.cts': 'typescript',
      'c.kt': 'kotlin',
      'd.graphql': 'graphql',
      'e.tf': 'hcl',
      'f.dart': 'dart',
      'g.mdx': 'markdown',
      'h.svelte': 'svelte',
    };
    for (const name of Object.keys(files)) {
      fs.writeFileSync(path.join(tmpDir, name), 'content');
    }

    const detected = new Map(scanDir(tmpDir).map((f) => [f.path, f.language]));
    for (const [name, language] of Object.entries(files)) {
      expect(detected.get(name)).toBe(language);
    }

    fs.removeSync(tmpDir);
  });

  it('should skip minified asset content', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/minified-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'app.min.js'), 'var a=1;');
    fs.writeFileSync(path.join(tmpDir, 'app.css'), 'body{margin:0}');

    const paths = scanDir(tmpDir).map((f) => f.path);

    expect(paths).toContain('app.css');
    expect(paths).not.toContain('app.min.js');

    fs.removeSync(tmpDir);
  });

  it('should skip files that are not valid UTF-8', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/non-utf8-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'legacy.txt'), Buffer.from([0xb0, 0xa1, 0x20, 0xff]));
    fs.writeFileSync(path.join(tmpDir, 'ok.txt'), 'plain text');

    const paths = scanDir(tmpDir).map((f) => f.path);

    expect(paths).toContain('ok.txt');
    expect(paths).not.toContain('legacy.txt');

    fs.removeSync(tmpDir);
  });

  it('should skip binary files with unknown extensions', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/binary-nul-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'data.dat'), Buffer.from([0x00, 0x01, 0x02]));
    fs.writeFileSync(path.join(tmpDir, 'notes.txt'), 'plain text');

    const paths = scanDir(tmpDir).map((f) => f.path);

    expect(paths).toContain('notes.txt');
    expect(paths).not.toContain('data.dat');

    fs.removeSync(tmpDir);
  });

  it('should prune gitignored directories with trailing-slash patterns', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/gitignore-dir-test');
    fs.mkdirSync(path.join(tmpDir, 'generated'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.gitignore'), 'generated/\n');
    fs.writeFileSync(path.join(tmpDir, 'generated', 'out.ts'), 'throw new Error("no");');
    fs.writeFileSync(path.join(tmpDir, 'index.ts'), 'export const ok = true;');

    const paths = scanDir(tmpDir).map((f) => f.path);
    const tree = buildTree(tmpDir);

    expect(paths).toContain('index.ts');
    expect(paths).not.toContain('generated/out.ts');
    expect(tree).not.toContain('generated/');

    fs.removeSync(tmpDir);
  });

  it('should respect nested .gitignore files within their directory scope', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/nested-gitignore-test');
    fs.mkdirSync(path.join(tmpDir, 'packages', 'api', 'generated'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.gitignore'), '# root rules\n');
    fs.writeFileSync(path.join(tmpDir, 'packages', 'api', '.gitignore'), 'generated/\n');
    fs.writeFileSync(path.join(tmpDir, 'packages', 'api', 'index.ts'), 'export const api = 1;');
    fs.writeFileSync(path.join(tmpDir, 'packages', 'api', 'generated', 'out.ts'), 'ignored');

    const { snippets, tree } = scanProject(tmpDir);
    const paths = snippets.map((f) => f.path);

    expect(paths).toContain('packages/api/index.ts');
    expect(paths).not.toContain('packages/api/generated/out.ts');
    expect(tree).not.toContain('generated/');

    fs.removeSync(tmpDir);
  });

  it('should let nested .gitignore negation override root ignore rules', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/nested-negation-test');
    fs.mkdirSync(path.join(tmpDir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.gitignore'), '*.log\n');
    fs.writeFileSync(path.join(tmpDir, 'sub', '.gitignore'), '!keep.log\n');
    fs.writeFileSync(path.join(tmpDir, 'root.log'), 'ignored');
    fs.writeFileSync(path.join(tmpDir, 'sub', 'other.log'), 'ignored');
    fs.writeFileSync(path.join(tmpDir, 'sub', 'keep.log'), 'kept');

    const paths = scanDir(tmpDir).map((f) => f.path);

    expect(paths).toContain('sub/keep.log');
    expect(paths).not.toContain('root.log');
    expect(paths).not.toContain('sub/other.log');

    fs.removeSync(tmpDir);
  });

  it('should ignore default directories case-insensitively on Windows', () => {
    if (process.platform !== 'win32' && process.platform !== 'darwin') return;

    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/default-ignore-case-test');
    fs.mkdirSync(path.join(tmpDir, 'NODE_MODULES'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'NODE_MODULES', 'pkg.js'), 'x');

    const paths = scanDir(tmpDir).map((f) => f.path);

    expect(paths).not.toContain('NODE_MODULES/pkg.js');

    fs.removeSync(tmpDir);
  });

  it('should apply .gitignore case-insensitively on Windows', () => {
    if (process.platform !== 'win32' && process.platform !== 'darwin') return;

    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/gitignore-case-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.gitignore'), 'IGNORED.ts\n');
    fs.writeFileSync(path.join(tmpDir, 'ignored.ts'), 'export const a = 1;');
    fs.writeFileSync(path.join(tmpDir, 'kept.ts'), 'export const b = 2;');

    const paths = scanDir(tmpDir).map((f) => f.path);

    expect(paths).toContain('kept.ts');
    expect(paths).not.toContain('ignored.ts');

    fs.removeSync(tmpDir);
  });

  it('should skip common build and dependency directories by default', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/default-ignore-test');
    fs.mkdirSync(path.join(tmpDir, 'target'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.venv'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.turbo'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.yarn', 'cache'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.dart_tool'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'target', 'main.rs'), 'fn main() {}');
    fs.writeFileSync(path.join(tmpDir, '.venv', 'lib.py'), 'x = 1');
    fs.writeFileSync(path.join(tmpDir, '.turbo', 'log.txt'), 'x');
    fs.writeFileSync(path.join(tmpDir, '.yarn', 'cache', 'pkg.zip'), 'x');
    fs.writeFileSync(path.join(tmpDir, '.dart_tool', 'package_config.json'), '{}');
    fs.writeFileSync(path.join(tmpDir, 'main.go'), 'package main');

    const paths = scanDir(tmpDir).map((f) => f.path);

    expect(paths).toContain('main.go');
    expect(paths).not.toContain('target/main.rs');
    expect(paths).not.toContain('.venv/lib.py');
    expect(paths).not.toContain('.turbo/log.txt');
    expect(paths).not.toContain('.yarn/cache/pkg.zip');
    expect(paths).not.toContain('.dart_tool/package_config.json');

    fs.removeSync(tmpDir);
  });

  it('should exclude explicitly provided output paths', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/exclude-path-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'GUIDE.md'), '# Existing guide');
    fs.writeFileSync(path.join(tmpDir, 'GUIDE.docweaver.md'), '# Generated guide');
    fs.writeFileSync(path.join(tmpDir, 'index.ts'), 'export const ok = true;');

    const { snippets, tree } = scanProject(tmpDir, {
      excludePaths: ['GUIDE.md', 'GUIDE.docweaver.md'],
    });
    const paths = snippets.map((f) => f.path);

    expect(paths).toContain('index.ts');
    expect(paths).not.toContain('GUIDE.md');
    expect(paths).not.toContain('GUIDE.docweaver.md');
    expect(tree).not.toContain('GUIDE');

    fs.removeSync(tmpDir);
  });

  it('should stop reading content after maxContentFiles while keeping the tree', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/content-cap-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    for (let i = 0; i < 5; i++) {
      fs.writeFileSync(path.join(tmpDir, `file-${i}.ts`), `export const v${i} = ${i};`);
    }

    const { snippets, tree } = scanProject(tmpDir, { maxContentFiles: 3 });

    expect(snippets).toHaveLength(3);
    expect(tree).toContain('file-4.ts');

    fs.removeSync(tmpDir);
  });

  it('should not truncate large manifest files', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/large-manifest-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    const dependencies = Object.fromEntries(
      Array.from({ length: 150 }, (_, i) => [`dep-${i}`, `^${i}.0.0`]),
    );
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'large-manifest', version: '3.1.4', dependencies }, null, 2),
    );

    const files = scanDir(tmpDir);
    const pkg = files.find((f) => f.path === 'package.json');

    expect(pkg?.content).not.toContain('truncated');
    expect(parseAllMetadata(files).name).toBe('large-manifest');
    expect(parseAllMetadata(files).version).toBe('3.1.4');

    fs.removeSync(tmpDir);
  });

  it('should strip UTF-8 BOM from file content', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/bom-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'index.ts'),
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('export const a = 1;')]),
    );

    const files = scanDir(tmpDir);
    const index = files.find((f) => f.path === 'index.ts');

    expect(index?.content).toBe('export const a = 1;');

    fs.removeSync(tmpDir);
  });

  it('should tolerate a UTF-8 BOM in .gitignore', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/gitignore-bom-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.gitignore'), '\uFEFFignored.ts\n');
    fs.writeFileSync(path.join(tmpDir, 'ignored.ts'), 'export const a = 1;');
    fs.writeFileSync(path.join(tmpDir, 'kept.ts'), 'export const b = 2;');

    const paths = scanDir(tmpDir).map((f) => f.path);

    expect(paths).toContain('kept.ts');
    expect(paths).not.toContain('ignored.ts');

    fs.removeSync(tmpDir);
  });

  it('should honor CRLF .gitignore files', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/gitignore-crlf-test');
    fs.removeSync(tmpDir);
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.gitignore'), 'ignored.ts\r\nnested-ignored.ts\r\n');
    fs.writeFileSync(path.join(tmpDir, 'ignored.ts'), 'export const a = 1;');
    fs.writeFileSync(path.join(tmpDir, 'kept.ts'), 'export const b = 2;');
    fs.writeFileSync(path.join(tmpDir, 'nested-ignored.ts'), 'export const c = 3;');

    const paths = scanDir(tmpDir).map((f) => f.path);

    expect(paths).toContain('kept.ts');
    expect(paths).not.toContain('ignored.ts');
    expect(paths).not.toContain('nested-ignored.ts');

    fs.removeSync(tmpDir);
  });

  it('should stop scanning beyond MAX_DEPTH', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/max-depth-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'shallow.ts'), 'export const a = 1;');

    let deepDir = tmpDir;
    for (let i = 0; i <= SCANNER.MAX_DEPTH; i++) {
      deepDir = path.join(deepDir, `d${i}`);
    }
    fs.mkdirSync(deepDir, { recursive: true });
    fs.writeFileSync(path.join(deepDir, 'deep.ts'), 'export const deep = 1;');

    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const paths = scanDir(tmpDir).map((f) => f.path);
      expect(paths).toContain('shallow.ts');
      expect(paths.some((p) => p.endsWith('deep.ts'))).toBe(false);
    } finally {
      logSpy.mockRestore();
      fs.removeSync(tmpDir);
    }
  });

  it('should honor .git/info/exclude', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/git-info-exclude-test');
    fs.mkdirSync(path.join(tmpDir, '.git', 'info'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.git', 'info', 'exclude'), 'ignored.ts\n');
    fs.writeFileSync(path.join(tmpDir, 'ignored.ts'), 'export const a = 1;');
    fs.writeFileSync(path.join(tmpDir, 'kept.ts'), 'export const b = 2;');

    const paths = scanDir(tmpDir).map((f) => f.path);

    expect(paths).toContain('kept.ts');
    expect(paths).not.toContain('ignored.ts');

    fs.removeSync(tmpDir);
  });

  it('should honor ancestor .gitignore rules when scanning a subdirectory', () => {
    const root = path.resolve(process.cwd(), 'tests/fixtures/ancestor-ignore-test');
    fs.removeSync(root);
    fs.mkdirSync(path.join(root, '.git', 'info'), { recursive: true });
    fs.writeFileSync(path.join(root, '.gitignore'), 'generated-at-root.ts\n');
    fs.writeFileSync(path.join(root, '.git', 'info', 'exclude'), 'excluded-by-info.ts\n');
    fs.mkdirSync(path.join(root, 'packages', 'app'), { recursive: true });
    fs.writeFileSync(path.join(root, 'packages', 'app', 'generated-at-root.ts'), 'x');
    fs.writeFileSync(path.join(root, 'packages', 'app', 'excluded-by-info.ts'), 'x');
    fs.writeFileSync(path.join(root, 'packages', 'app', 'kept.ts'), 'y');

    const paths = scanDir(path.join(root, 'packages', 'app')).map((f) => f.path);

    expect(paths).toContain('kept.ts');
    expect(paths).not.toContain('generated-at-root.ts');
    expect(paths).not.toContain('excluded-by-info.ts');

    fs.removeSync(root);
  });

  it('should honor .ignore files at root and nested levels', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/dot-ignore-test');
    fs.removeSync(tmpDir);
    fs.mkdirSync(path.join(tmpDir, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.ignore'), 'root-ignored.ts\n');
    fs.writeFileSync(path.join(tmpDir, 'root-ignored.ts'), 'export const a = 1;');
    fs.writeFileSync(path.join(tmpDir, 'kept.ts'), 'export const b = 2;');
    fs.writeFileSync(path.join(tmpDir, 'nested', '.ignore'), 'inner-ignored.ts\n');
    fs.writeFileSync(path.join(tmpDir, 'nested', 'inner-ignored.ts'), 'export const c = 3;');
    fs.writeFileSync(path.join(tmpDir, 'nested', 'inner-kept.ts'), 'export const d = 4;');

    const paths = scanDir(tmpDir).map((f) => f.path);

    expect(paths).toContain('kept.ts');
    expect(paths).toContain('nested/inner-kept.ts');
    expect(paths).not.toContain('root-ignored.ts');
    expect(paths).not.toContain('nested/inner-ignored.ts');

    fs.removeSync(tmpDir);
  });

  it('should allow a later .gitignore rule to re-include a directory', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/unignore-dir-test');
    fs.mkdirSync(path.join(tmpDir, 'generated'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.gitignore'), 'generated/\n!generated/\n');
    fs.writeFileSync(path.join(tmpDir, 'generated', 'keep.ts'), 'export const a = 1;');

    const { snippets, tree } = scanProject(tmpDir);

    expect(snippets.map((f) => f.path)).toContain('generated/keep.ts');
    expect(tree).toContain('generated/');

    fs.removeSync(tmpDir);
  });

  it('should follow file symlinks and skip directory symlinks', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/symlink-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'real.ts'), 'export const real = 1;');
    fs.mkdirSync(path.join(tmpDir, 'nested'));
    fs.writeFileSync(path.join(tmpDir, 'nested', 'inner.ts'), 'export const inner = 1;');
    fs.writeFileSync(path.join(tmpDir, '.env'), 'SECRET=value');
    fs.mkdirSync(path.join(tmpDir, 'dist'));
    fs.writeFileSync(path.join(tmpDir, 'dist', 'built.ts'), 'export const built = 1;');
    fs.writeFileSync(path.join(tmpDir, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Generated target');

    try {
      fs.symlinkSync('real.ts', path.join(tmpDir, 'link.ts'), 'file');
      fs.symlinkSync('real.ts', path.join(tmpDir, 'link2.ts'), 'file');
      fs.symlinkSync('nested', path.join(tmpDir, 'linkdir'), 'dir');
      fs.symlinkSync('.env', path.join(tmpDir, 'config.txt'), 'file');
      fs.symlinkSync(path.join('dist', 'built.ts'), path.join(tmpDir, 'alias.ts'), 'file');
      fs.symlinkSync('logo.png', path.join(tmpDir, 'fake.txt'), 'file');
      fs.symlinkSync('README.md', path.join(tmpDir, 'guide.md'), 'file');
    } catch {
      // Windows 无权限创建符号链接时跳过该用例
      fs.removeSync(tmpDir);
      return;
    }

    const outside = path.resolve(tmpDir, '..', 'symlink-outside.txt');
    fs.writeFileSync(outside, 'secret outside content');
    let outsideLinkCreated = false;
    try {
      fs.symlinkSync(outside, path.join(tmpDir, 'leak.ts'), 'file');
      outsideLinkCreated = true;
    } catch {
      // 忽略链接创建失败
    }

    const paths = scanDir(tmpDir).map((f) => f.path);

    expect(paths).toContain('link.ts');
    // 两个链接指向同一文件时只保留一个
    expect(['link.ts', 'link2.ts'].filter((p) => paths.includes(p))).toHaveLength(1);
    expect(paths).not.toContain('linkdir/inner.ts');
    expect(paths).not.toContain('config.txt');
    expect(paths).not.toContain('alias.ts');
    expect(paths).not.toContain('fake.txt');
    expect(paths).not.toContain('guide.md');
    if (outsideLinkCreated) {
      expect(paths).not.toContain('leak.ts');
    }

    fs.removeSync(outside);
    fs.removeSync(tmpDir);
  });

  it('should cap directory tree lines while keeping snippets', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/tree-cap-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    for (let i = 0; i < 6; i++) {
      fs.writeFileSync(path.join(tmpDir, `file-${i}.ts`), `export const v${i} = ${i};`);
    }

    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const { tree, snippets } = scanProject(tmpDir, { maxTreeLines: 3 });
      const treeLines = tree.split('\n').filter(Boolean);

      expect(treeLines).toHaveLength(3);
      expect(snippets).toHaveLength(6);
    } finally {
      logSpy.mockRestore();
      fs.removeSync(tmpDir);
    }
  });

  it('should skip root README files but keep nested docs README', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/readme-skip-test');
    fs.mkdirSync(path.join(tmpDir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Existing');
    fs.writeFileSync(path.join(tmpDir, 'README.docweaver.md'), '# Generated');
    fs.writeFileSync(path.join(tmpDir, 'README.en.md'), '# English');
    fs.writeFileSync(path.join(tmpDir, 'docs', 'README.md'), '# Nested docs');
    fs.writeFileSync(path.join(tmpDir, 'index.ts'), 'export const a = 1;');

    const paths = scanDir(tmpDir).map((f) => f.path);

    expect(paths).toContain('index.ts');
    expect(paths).toContain('docs/README.md');
    expect(paths).not.toContain('README.md');
    expect(paths).not.toContain('README.docweaver.md');
    expect(paths).not.toContain('README.en.md');

    fs.removeSync(tmpDir);
  });

  it('should keep lockfile entries without reading their content', () => {
    const tmpDir = path.resolve(process.cwd(), 'tests/fixtures/lockfile-test');
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'lock-app', version: '1.0.0' }),
    );
    fs.writeFileSync(path.join(tmpDir, 'package-lock.json'), '{'.repeat(1000));
    fs.writeFileSync(path.join(tmpDir, 'index.ts'), 'export const a = 1;');

    const files = scanDir(tmpDir);
    const lock = files.find((f) => f.path === 'package-lock.json');

    expect(lock).toBeDefined();
    expect(lock!.content).toBe('');
    expect(parseAllMetadata(files).packageManager).toBe('npm');

    fs.removeSync(tmpDir);
  });
});

describe('parseAllMetadata', () => {
  it('should parse go.mod', () => {
    const meta = parseAllMetadata([
      {
        path: 'go.mod',
        content:
          'module github.com/example/app\n\ngo 1.21\n\nrequire (\n\tgithub.com/gorilla/mux v1.8.0\n)',
        language: 'text',
      },
    ]);
    expect(meta.name).toBe('github.com/example/app');
    expect(meta.goVersion).toBe('1.21');
    expect(meta.packageManager).toBe('go');
    expect(meta.dependencies).toContain('github.com/gorilla/mux');
  });

  it('should fall back to the Go toolchain directive for the version', () => {
    const meta = parseAllMetadata([
      {
        path: 'go.mod',
        content: 'module github.com/example/app\n\ntoolchain go1.23.1',
        language: 'text',
      },
    ]);

    expect(meta.goVersion).toBe('1.23.1');
  });

  it('should parse Cargo.toml', () => {
    const meta = parseAllMetadata([
      {
        path: 'Cargo.toml',
        content:
          '[package]\nname = "my-app"\nversion = "0.2.0"\nlicense = "MIT"\nrust-version = "1.70"\n\n' +
          '[dependencies]\nserde = { version = "1", features = ["derive"] }\ntokio = "1.0"\n\n' +
          '[dev-dependencies]\nproptest = "1"',
        language: 'toml',
      },
    ]);
    expect(meta.name).toBe('my-app');
    expect(meta.version).toBe('0.2.0');
    expect(meta.license).toBe('MIT');
    expect(meta.rustVersion).toBe('1.70');
    expect(meta.packageManager).toBe('cargo');
    expect(meta.dependencies).toContain('serde');
    expect(meta.dependencies).toContain('tokio');
    expect(meta.dependencies).not.toContain('proptest');
    expect(meta.devDependencies).toContain('proptest');
  });

  it('should parse Cargo workspace-inherited dependencies', () => {
    const meta = parseAllMetadata([
      {
        path: 'Cargo.toml',
        content:
          '[package]\nname = "ws-app"\n\n[dependencies]\nserde.workspace = true\n' +
          '[dev-dependencies]\ntokio.workspace = true',
        language: 'toml',
      },
    ]);

    expect(meta.dependencies).toContain('serde');
    expect(meta.devDependencies).toContain('tokio');
  });

  it('should not use Cargo dependency table versions as the crate version', () => {
    const meta = parseAllMetadata([
      {
        path: 'Cargo.toml',
        content:
          '[package]\nname = "inherited-crate"\nversion.workspace = true\n\n' +
          '[workspace.package]\nversion = "2.0.0"\n\n' +
          '[dependencies.serde]\nversion = "1.0"',
        language: 'toml',
      },
    ]);

    expect(meta.version).toBe('2.0.0');
  });

  it('should parse CRLF TOML manifests', () => {
    const cargo = parseAllMetadata([
      {
        path: 'Cargo.toml',
        content: '[package]\r\nname = "crlf-crate"\r\nversion = "1.2.3"\r\n',
        language: 'toml',
      },
    ]);
    expect(cargo.name).toBe('crlf-crate');
    expect(cargo.version).toBe('1.2.3');

    const python = parseAllMetadata([
      {
        path: 'pyproject.toml',
        content: '[project]\r\nname = "crlf-py"\r\nversion = "2.0.0"\r\n',
        language: 'toml',
      },
    ]);
    expect(python.name).toBe('crlf-py');
    expect(python.version).toBe('2.0.0');
  });

  it('should parse Cargo workspace and target-scoped dependency tables', () => {
    const meta = parseAllMetadata([
      {
        path: 'Cargo.toml',
        content:
          '[workspace.dependencies]\nserde = "1"\n\n' +
          "[target.'cfg(unix)'.dependencies]\nlibc = '0.2'\n\n" +
          "[target.'cfg(windows)'.dev-dependencies]\nwinapi = '0.3'",
        language: 'toml',
      },
    ]);

    expect(meta.dependencies).toEqual(['serde', 'libc']);
    expect(meta.devDependencies).toEqual(['winapi']);
  });

  it('should parse pyproject.toml', () => {
    const meta = parseAllMetadata([
      {
        path: 'pyproject.toml',
        content:
          '[project]\nname = "py-app"\nversion = "1.2.3"\nlicense = "MIT"\n' +
          'requires-python = ">=3.11"\n' +
          'dependencies = [\n  "requests>=2.0",\n  "flask[async]",\n]',
        language: 'toml',
      },
    ]);
    expect(meta.name).toBe('py-app');
    expect(meta.version).toBe('1.2.3');
    expect(meta.license).toBe('MIT');
    expect(meta.packageManager).toBe('poetry/pip');
    expect(meta.pythonVersion).toBe('3.11');
    expect(meta.dependencies).toContain('requests');
    expect(meta.dependencies).toContain('flask');
  });

  it('should parse PEP 621 inline-table license', () => {
    const meta = parseAllMetadata([
      {
        path: 'pyproject.toml',
        content: '[project]\nname = "x"\nlicense = { text = "Apache-2.0" }',
        language: 'toml',
      },
    ]);

    expect(meta.license).toBe('Apache-2.0');
  });

  it('should parse PEP 621 single-line dependency arrays', () => {
    const meta = parseAllMetadata([
      {
        path: 'pyproject.toml',
        content:
          '[project]\nname = "inline-deps"\ndependencies = ["requests[socks]>=2.0", "flask>=3.0"]',
        language: 'toml',
      },
    ]);

    expect(meta.dependencies).toContain('requests');
    expect(meta.dependencies).toContain('flask');
  });

  it('should not use tool-section versions as the Python project version', () => {
    const meta = parseAllMetadata([
      {
        path: 'pyproject.toml',
        content:
          '[tool.commitizen]\nversion = "9.9.9"\n\n' +
          '[project]\nname = "real-py"\ndescription = "python app"',
        language: 'toml',
      },
    ]);

    expect(meta.name).toBe('real-py');
    expect(meta.description).toBe('python app');
    expect(meta.version).toBe('0.1.0');
  });

  it('should parse Poetry dependency tables', () => {
    const meta = parseAllMetadata([
      {
        path: 'pyproject.toml',
        content:
          '[tool.poetry]\nname = "poetry-app"\n\n' +
          '[tool.poetry.dependencies]\npython = "^3.11"\nrequests = "^2.31"\n',
        language: 'toml',
      },
    ]);
    expect(meta.dependencies).toContain('requests');
    expect(meta.dependencies).not.toContain('python');
  });

  it('should parse Poetry dev dependency groups', () => {
    const meta = parseAllMetadata([
      {
        path: 'pyproject.toml',
        content:
          '[project]\nname = "poetry-dev"\n\n' +
          '[tool.poetry.group.dev.dependencies]\npytest = "^8"\nruff = "^0.5"\n',
        language: 'toml',
      },
    ]);

    expect(meta.devDependencies).toContain('pytest');
    expect(meta.devDependencies).toContain('ruff');
  });

  it('should merge multiple Poetry dependency groups', () => {
    const meta = parseAllMetadata([
      {
        path: 'pyproject.toml',
        content:
          '[project]\nname = "poetry-groups"\n\n' +
          '[tool.poetry.group.dev.dependencies]\npytest = "^8"\n\n' +
          '[tool.poetry.group.test.dependencies]\ncoverage = "^7"\n',
        language: 'toml',
      },
    ]);

    expect(meta.devDependencies).toContain('pytest');
    expect(meta.devDependencies).toContain('coverage');
  });

  it('should read the Python version from Poetry dependency constraints', () => {
    const meta = parseAllMetadata([
      {
        path: 'pyproject.toml',
        content:
          '[tool.poetry]\nname = "poetry-py"\n\n' +
          '[tool.poetry.dependencies]\npython = "^3.12"\nrequests = "^2.31"\n',
        language: 'toml',
      },
    ]);

    expect(meta.pythonVersion).toBe('3.12');
  });

  it('should parse PEP 621 optional dependencies as dev dependencies', () => {
    const meta = parseAllMetadata([
      {
        path: 'pyproject.toml',
        content:
          '[project]\nname = "optional-deps"\n\n' +
          '[project.optional-dependencies]\ntest = [\n  "pytest>=7",\n  "mypy[mypy]>=1.0"\n]\n',
        language: 'toml',
      },
    ]);

    expect(meta.devDependencies).toContain('pytest');
    expect(meta.devDependencies).toContain('mypy');
  });

  it('should parse Pipfile dependencies', () => {
    const meta = parseAllMetadata([
      {
        path: 'Pipfile',
        content:
          '[[source]]\nurl = "https://pypi.org/simple"\n\n' +
          '[requires]\npython_version = "3.10"\n\n' +
          '[packages]\nrequests = "*"\nflask = ">=2.0"\n\n' +
          '[dev-packages]\npytest = "*"',
        language: 'text',
      },
    ]);
    expect(meta.packageManager).toBe('pipenv');
    expect(meta.pythonVersion).toBe('3.10');
    expect(meta.dependencies).toContain('requests');
    expect(meta.dependencies).toContain('flask');
    expect(meta.devDependencies).toContain('pytest');
  });

  it('should prefer Pipfile over requirements.txt for the package manager', () => {
    const meta = parseAllMetadata([
      {
        path: 'Pipfile',
        content: '[packages]\nflask = "*"',
        language: 'text',
      },
      {
        path: 'requirements.txt',
        content: 'requests',
        language: 'text',
      },
    ]);

    expect(meta.packageManager).toBe('pipenv');
    expect(meta.dependencies).toContain('flask');
  });

  it('should prefer specific Python lockfile managers', () => {
    const base = {
      path: 'pyproject.toml',
      content: '[project]\nname = "py-lock-app"',
      language: 'toml',
    };
    const uv = parseAllMetadata([base, { path: 'uv.lock', content: '', language: 'text' }]);
    const poetry = parseAllMetadata([base, { path: 'poetry.lock', content: '', language: 'text' }]);

    expect(uv.packageManager).toBe('uv');
    expect(poetry.packageManager).toBe('poetry');
  });

  it('should match ecosystem config filenames case-insensitively', () => {
    const meta = parseAllMetadata([
      {
        path: 'sub\\CARGO.TOML',
        content: '[package]\nname = "cased"\nversion = "1.0.0"',
        language: 'toml',
      },
    ]);
    expect(meta.name).toBe('cased');
    expect(meta.packageManager).toBe('cargo');
  });

  it('should parse composer.json', () => {
    const meta = parseAllMetadata([
      {
        path: 'composer.json',
        content: JSON.stringify({
          name: 'acme/app',
          version: '1.2.0',
          license: 'MIT',
          require: { php: '>=8.1', 'ext-json': '*', 'monolog/monolog': '^3' },
          'require-dev': { 'phpunit/phpunit': '^10' },
        }),
        language: 'json',
      },
    ]);
    expect(meta.name).toBe('acme/app');
    expect(meta.version).toBe('1.2.0');
    expect(meta.license).toBe('MIT');
    expect(meta.phpVersion).toBe('8.1');
    expect(meta.packageManager).toBe('composer');
    expect(meta.dependencies).toContain('monolog/monolog');
    expect(meta.dependencies).not.toContain('php');
    expect(meta.dependencies).not.toContain('ext-json');
    expect(meta.devDependencies).toContain('phpunit/phpunit');
  });

  it('should parse pubspec.yaml', () => {
    const meta = parseAllMetadata([
      {
        path: 'pubspec.yaml',
        content:
          'name: my_app # app name\nversion: 1.0.0 # release\n\n' +
          "environment:\n  sdk: '>=3.0.0 <4.0.0'\n\n" +
          'dependencies:\n  flutter:\n    sdk: flutter\n  http: ^1.0.0\n  provider: ^6.0.0\n\n' +
          'dev_dependencies:\n  flutter_test:\n    sdk: flutter\n  mockito: ^5.0.0',
        language: 'yaml',
      },
    ]);
    expect(meta.name).toBe('my_app');
    expect(meta.version).toBe('1.0.0');
    expect(meta.dartVersion).toBe('3.0');
    expect(meta.packageManager).toBe('pub');
    expect(meta.dependencies).toContain('http');
    expect(meta.dependencies).toContain('provider');
    expect(meta.dependencies).not.toContain('flutter');
    expect(meta.devDependencies).toContain('mockito');
    expect(meta.devDependencies).not.toContain('flutter_test');
  });

  it('should parse Maven pom.xml', () => {
    const meta = parseAllMetadata([
      {
        path: 'pom.xml',
        content:
          '<project>\n<modelVersion>4.0.0</modelVersion>\n<artifactId>demo</artifactId>\n<version>1.0.0</version>\n' +
          '<properties><maven.compiler.source>17</maven.compiler.source></properties>\n' +
          '<dependencies>\n  <!-- <dependency><groupId>org.example</groupId><artifactId>commented</artifactId></dependency> -->\n' +
          '  <dependency><groupId>org.example</groupId><artifactId>lib-a</artifactId></dependency>\n' +
          '  <dependency><groupId>org.example</groupId><artifactId>lib-b</artifactId></dependency>\n</dependencies>\n</project>',
        language: 'xml',
      },
    ]);
    expect(meta.name).toBe('demo');
    expect(meta.version).toBe('1.0.0');
    expect(meta.javaVersion).toBe('17');
    expect(meta.packageManager).toBe('maven');
    expect(meta.dependencies).toContain('lib-a');
    expect(meta.dependencies).toContain('lib-b');
    expect(meta.dependencies).not.toContain('commented');
  });

  it('should ignore the Maven parent block when reading project coordinates', () => {
    const meta = parseAllMetadata([
      {
        path: 'pom.xml',
        content:
          '<project>\n<parent>\n<groupId>org.example</groupId>\n' +
          '<artifactId>parent-root</artifactId>\n<version>9.9.9</version>\n</parent>\n' +
          '<artifactId>real-app</artifactId>\n<version>1.2.3</version>\n</project>',
        language: 'xml',
      },
    ]);

    expect(meta.name).toBe('real-app');
    expect(meta.version).toBe('1.2.3');
  });

  it('should classify test-scoped Maven dependencies as dev dependencies', () => {
    const meta = parseAllMetadata([
      {
        path: 'pom.xml',
        content:
          '<project>\n<artifactId>demo</artifactId>\n<dependencies>\n' +
          '<dependency><groupId>org.example</groupId><artifactId>main-lib</artifactId></dependency>\n' +
          '<dependency><groupId>junit</groupId><artifactId>junit</artifactId><scope>test</scope></dependency>\n' +
          '</dependencies>\n</project>',
        language: 'xml',
      },
    ]);

    expect(meta.dependencies).toContain('main-lib');
    expect(meta.dependencies).not.toContain('junit');
    expect(meta.devDependencies).toContain('junit');
  });

  it('should not use dependency versions as the Maven project version', () => {
    const meta = parseAllMetadata([
      {
        path: 'pom.xml',
        content:
          '<project>\n<artifactId>inherited-version-app</artifactId>\n' +
          '<dependencies>\n<dependency>\n<groupId>org.example</groupId>\n' +
          '<artifactId>lib</artifactId>\n<version>9.9.9</version>\n</dependency>\n</dependencies>\n</project>',
        language: 'xml',
      },
    ]);

    expect(meta.name).toBe('inherited-version-app');
    expect(meta.version).toBe('0.1.0');
  });

  it('should parse Gradle build.gradle', () => {
    const meta = parseAllMetadata([
      {
        path: 'build.gradle',
        content:
          "rootProject.name = 'grad-app'\nsourceCompatibility = '17'\n\n" +
          'dependencies {\n  implementation \'org.example:lib-a:1.0\'\n  testImplementation("org.example:lib-b:2.0")\n}',
        language: 'groovy',
      },
    ]);
    expect(meta.name).toBe('grad-app');
    expect(meta.packageManager).toBe('gradle');
    expect(meta.javaVersion).toBe('17');
    expect(meta.dependencies).toContain('lib-a');
    expect(meta.dependencies).not.toContain('lib-b');
    expect(meta.devDependencies).toContain('lib-b');
  });

  it('should parse Gradle Kotlin DSL build.gradle.kts', () => {
    const meta = parseAllMetadata([
      {
        path: 'build.gradle.kts',
        content:
          'rootProject.name = "kts-app"\njvmTarget.set(JvmTarget.JVM_17)\n\n' +
          'dependencies {\n  implementation("org.example:lib-k:3.0")\n}',
        language: 'kotlin',
      },
    ]);
    expect(meta.name).toBe('kts-app');
    expect(meta.packageManager).toBe('gradle');
    expect(meta.javaVersion).toBe('17');
    expect(meta.dependencies).toContain('lib-k');
  });

  it('should normalize legacy Java version constants', () => {
    const meta = parseAllMetadata([
      {
        path: 'build.gradle',
        content: 'sourceCompatibility = JavaVersion.VERSION_1_8',
        language: 'groovy',
      },
    ]);

    expect(meta.javaVersion).toBe('1.8');
  });

  it('should read the project version from Gradle build files', () => {
    const meta = parseAllMetadata([
      {
        path: 'build.gradle',
        content: 'rootProject.name = "gradle-app"\nversion = "2.3.4"',
        language: 'groovy',
      },
    ]);

    expect(meta.name).toBe('gradle-app');
    expect(meta.version).toBe('2.3.4');
  });

  it('should classify Gradle test dependencies as dev dependencies', () => {
    const meta = parseAllMetadata([
      {
        path: 'build.gradle',
        content:
          'dependencies {\n' +
          '  implementation("org.example:main-lib:1.0")\n' +
          '  testImplementation("junit:junit:4.13")\n' +
          '  testRuntimeOnly("org.junit:engine:5.0")\n' +
          '}',
        language: 'groovy',
      },
    ]);

    expect(meta.dependencies).toContain('main-lib');
    expect(meta.dependencies).not.toContain('junit');
    expect(meta.devDependencies).toContain('junit');
    expect(meta.devDependencies).toContain('engine');
  });

  it('should parse Gradle jvmToolchain and ignore commented dependencies', () => {
    const meta = parseAllMetadata([
      {
        path: 'build.gradle',
        content:
          'rootProject.name = "toolchain-app"\njvmToolchain(21)\n\n' +
          'dependencies {\n  // implementation "org.example:commented:1.0"\n' +
          '  /* implementation "org.example:block:1.0" */\n' +
          '  implementation "org.example:real:1.0"\n}',
        language: 'groovy',
      },
    ]);
    expect(meta.javaVersion).toBe('21');
    expect(meta.dependencies).toContain('real');
    expect(meta.dependencies).not.toContain('commented');
    expect(meta.dependencies).not.toContain('block');
  });

  it('should parse requirements.txt', () => {
    const meta = parseAllMetadata([
      {
        path: 'requirements.txt',
        content: 'flask>=2.0\nrequests==2.28.0\n# comment\nnumpy\n-r base.txt',
        language: 'text',
      },
    ]);
    expect(meta.packageManager).toBe('pip');
    expect(meta.dependencies).toContain('flask');
    expect(meta.dependencies).toContain('requests');
    expect(meta.dependencies).toContain('numpy');
    expect(meta.dependencies).not.toContain('-r base.txt');
  });

  it('should strip extras and environment markers from requirements.txt', () => {
    const meta = parseAllMetadata([
      {
        path: 'requirements.txt',
        content:
          'requests[socks]>=2.0 ; python_version >= "3.8"\n' +
          'uvicorn[standard]==0.30\n' +
          'pkg @ https://example.com/pkg.whl',
        language: 'text',
      },
    ]);

    expect(meta.dependencies).toEqual(['requests', 'uvicorn', 'pkg']);
  });

  it('should parse split requirement files under requirements/', () => {
    const meta = parseAllMetadata([
      {
        path: 'requirements/base.txt',
        content: 'flask>=3.0\ndjango==5.0\n',
        language: 'text',
      },
      {
        path: 'requirements/dev.txt',
        content: 'pytest>=8\n',
        language: 'text',
      },
    ]);

    expect(meta.packageManager).toBe('pip');
    expect(meta.dependencies).toContain('flask');
    expect(meta.dependencies).toContain('django');
    expect(meta.dependencies).not.toContain('pytest');
  });

  it('should parse legacy setup.cfg metadata and dependencies', () => {
    const meta = parseAllMetadata([
      {
        path: 'setup.cfg',
        content:
          '[metadata]\nname = cfg-app\nversion = 1.0.0\n' +
          'description = Legacy package\nlicense = BSD-3-Clause\n\n' +
          '[options]\npython_requires = >=3.9\ninstall_requires =\n' +
          '    requests>=2\n    flask\n\n' +
          '[options.extras_require]\ndev =\n    pytest\n',
        language: 'text',
      },
    ]);

    expect(meta.name).toBe('cfg-app');
    expect(meta.version).toBe('1.0.0');
    expect(meta.description).toBe('Legacy package');
    expect(meta.license).toBe('BSD-3-Clause');
    expect(meta.pythonVersion).toBe('3.9');
    expect(meta.packageManager).toBe('pip');
    expect(meta.dependencies).toEqual(['requests', 'flask']);
    expect(meta.devDependencies).toContain('pytest');
  });

  it('should parse legacy setup.py metadata and dependencies', () => {
    const meta = parseAllMetadata([
      {
        path: 'setup.py',
        content:
          'from setuptools import setup\n\nsetup(\n' +
          '    name="py-app",\n    version="0.3.0",\n' +
          '    description="A legacy app",\n    license="MIT",\n' +
          '    python_requires=">=3.8",\n' +
          '    install_requires=["requests>=2", "click"],\n)\n',
        language: 'python',
      },
    ]);

    expect(meta.name).toBe('py-app');
    expect(meta.version).toBe('0.3.0');
    expect(meta.description).toBe('A legacy app');
    expect(meta.license).toBe('MIT');
    expect(meta.pythonVersion).toBe('3.8');
    expect(meta.packageManager).toBe('pip');
    expect(meta.dependencies).toEqual(['requests', 'click']);
  });

  it('should detect package managers even when manifest name is missing', () => {
    const cargo = parseAllMetadata([
      { path: 'Cargo.toml', content: '[dependencies]\nserde = "1"', language: 'toml' },
    ]);
    expect(cargo.packageManager).toBe('cargo');

    const python = parseAllMetadata([
      {
        path: 'pyproject.toml',
        content: '[project]\nrequires-python = ">=3.11"',
        language: 'toml',
      },
    ]);
    expect(python.packageManager).toBe('poetry/pip');

    const go = parseAllMetadata([{ path: 'go.mod', content: 'go 1.22', language: 'text' }]);
    expect(go.packageManager).toBe('go');
  });

  it('should read Node and Python versions from version files', () => {
    const node = parseAllMetadata([{ path: '.nvmrc', content: 'v20.11.1\n', language: 'text' }]);
    expect(node.nodeVersion).toBe('20.11.1');
    expect(node.packageManager).toBe('npm');

    const nodeAlt = parseAllMetadata([
      { path: '.node-version', content: '22\n', language: 'text' },
    ]);
    expect(nodeAlt.nodeVersion).toBe('22');

    const python = parseAllMetadata([
      { path: '.python-version', content: '3.11.4\n', language: 'text' },
    ]);
    expect(python.pythonVersion).toBe('3.11.4');
  });

  it('should read versions from .tool-versions', () => {
    const meta = parseAllMetadata([
      {
        path: '.tool-versions',
        content: 'nodejs 20.11.1\npython 3.12.2\n',
        language: 'text',
      },
    ]);

    expect(meta.nodeVersion).toBe('20.11.1');
    expect(meta.pythonVersion).toBe('3.12.2');
  });

  it('should read the Node version from volta configuration', () => {
    const meta = parseAllMetadata([
      {
        path: 'package.json',
        content: '{"name":"volta-app","volta":{"node":"20.10.0"}}',
        language: 'json',
      },
    ]);

    expect(meta.nodeVersion).toBe('20.10.0');
  });

  it('should ignore non-version content in version files', () => {
    const meta = parseAllMetadata([{ path: '.nvmrc', content: 'lts/iron\n', language: 'text' }]);
    expect(meta.nodeVersion).toBeUndefined();
  });

  it('should parse project descriptions across ecosystems', () => {
    const node = parseAllMetadata([
      {
        path: 'package.json',
        content: '{"name":"x","description":"A useful Node tool"}',
        language: 'json',
      },
    ]);
    expect(node.description).toBe('A useful Node tool');

    const cargo = parseAllMetadata([
      {
        path: 'Cargo.toml',
        content: '[package]\nname = "c"\ndescription = "A Rust crate"',
        language: 'toml',
      },
    ]);
    expect(cargo.description).toBe('A Rust crate');

    const python = parseAllMetadata([
      {
        path: 'pyproject.toml',
        content: '[project]\nname = "p"\ndescription = "A Python app"',
        language: 'toml',
      },
    ]);
    expect(python.description).toBe('A Python app');

    const dart = parseAllMetadata([
      {
        path: 'pubspec.yaml',
        content: 'name: d\ndescription: A Dart app',
        language: 'yaml',
      },
    ]);
    expect(dart.description).toBe('A Dart app');

    const php = parseAllMetadata([
      {
        path: 'composer.json',
        content: '{"name":"v/p","description":"A PHP package"}',
        language: 'json',
      },
    ]);
    expect(php.description).toBe('A PHP package');
  });

  it('should support the legacy license object in package.json', () => {
    const meta = parseAllMetadata([
      {
        path: 'package.json',
        content: '{"name":"legacy","version":"1.0.0","license":{"type":"ISC"}}',
        language: 'json',
      },
    ]);

    expect(meta.license).toBe('ISC');
  });

  it('should detect the license from LICENSE files', () => {
    const mit = parseAllMetadata([
      {
        path: 'LICENSE',
        content:
          'MIT License\n\nCopyright (c) 2024\n\nPermission is hereby granted, free of charge, to any person...',
        language: 'text',
      },
    ]);
    expect(mit.license).toBe('MIT');

    const apache = parseAllMetadata([
      {
        path: 'LICENSE.md',
        content: 'Apache License\nVersion 2.0, January 2004\nhttp://www.apache.org/licenses/',
        language: 'markdown',
      },
    ]);
    expect(apache.license).toBe('Apache-2.0');

    const gpl = parseAllMetadata([
      {
        path: 'COPYING',
        content: 'GNU GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007',
        language: 'text',
      },
    ]);
    expect(gpl.license).toBe('GPL-3.0');

    const variant = parseAllMetadata([
      {
        path: 'LICENSE-MIT',
        content: 'MIT License\n\nPermission is hereby granted, free of charge...',
        language: 'text',
      },
    ]);
    expect(variant.license).toBe('MIT');
  });

  it('should detect additional LICENSE variants', () => {
    const cases: Array<[string, string]> = [
      ['GNU GENERAL PUBLIC LICENSE\nVersion 2, June 1991', 'GPL-2.0'],
      ['Mozilla Public License Version 2.0', 'MPL-2.0'],
      ['BSD 3-Clause License', 'BSD-3-Clause'],
      ['ISC License', 'ISC'],
      ['This is free and unencumbered software released into the public domain.', 'Unlicense'],
    ];

    for (const [content, expected] of cases) {
      const meta = parseAllMetadata([{ path: 'LICENSE', content, language: 'text' }]);
      expect(meta.license).toBe(expected);
    }

    const unknown = parseAllMetadata([
      { path: 'LICENSE', content: 'Custom proprietary terms', language: 'text' },
    ]);
    expect(unknown.license).toBeUndefined();
  });

  it('should fall back to LICENSE text when package.json points to a file', () => {
    const meta = parseAllMetadata([
      {
        path: 'package.json',
        content: '{"name":"x","license":"SEE LICENSE IN LICENSE"}',
        language: 'json',
      },
      {
        path: 'LICENSE',
        content: 'MIT License\n\nPermission is hereby granted, free of charge...',
        language: 'text',
      },
    ]);

    expect(meta.license).toBe('MIT');
  });

  it('should ignore malformed composer.json', () => {
    const meta = parseAllMetadata([
      { path: 'composer.json', content: '{bad json', language: 'json' },
    ]);

    expect(meta.packageManager).toBeUndefined();
  });

  it('should refine the Python package manager from lockfiles', () => {
    const pdm = parseAllMetadata([
      { path: 'pyproject.toml', content: '[project]\nname = "pdm-app"', language: 'toml' },
      { path: 'pdm.lock', content: '', language: 'text' },
    ]);
    expect(pdm.packageManager).toBe('pdm');

    const pipenv = parseAllMetadata([
      { path: 'pyproject.toml', content: '[project]\nname = "pipenv-app"', language: 'toml' },
      { path: 'Pipfile.lock', content: '', language: 'json' },
    ]);
    expect(pipenv.packageManager).toBe('pipenv');
  });

  it('should ignore non-object package.json and composer.json', () => {
    const nodeMeta = parseAllMetadata([{ path: 'package.json', content: '[]', language: 'json' }]);
    expect(nodeMeta.name).toBe('待补充');
    expect(nodeMeta.packageManager).toBeUndefined();

    const phpMeta = parseAllMetadata([{ path: 'composer.json', content: '[]', language: 'json' }]);
    expect(phpMeta.packageManager).toBeUndefined();
  });

  it('should fallback when no package files found', () => {
    const meta = parseAllMetadata([]);
    expect(meta.name).toBe('待补充');
    expect(meta.version).toBe('0.1.0');
  });

  it('should prefer package.json name over go.mod when both exist', () => {
    const meta = parseAllMetadata([
      { path: 'package.json', content: '{"name":"node-app","version":"1.0.0"}', language: 'json' },
      { path: 'go.mod', content: 'module github.com/example/app\n\ngo 1.21', language: 'text' },
    ]);
    expect(meta.name).toBe('node-app');
    expect(meta.packageManager).toBe('npm');
  });

  it('should prefer the packageManager field over lockfiles', () => {
    const meta = parseAllMetadata([
      {
        path: 'package.json',
        content: JSON.stringify({
          name: 'corepack-app',
          packageManager: 'pnpm@9.1.0',
        }),
        language: 'json',
      },
      { path: 'package-lock.json', content: '', language: 'json' },
    ]);
    expect(meta.packageManager).toBe('pnpm');
  });

  it('should detect package manager from lockfiles', () => {
    const pnpmMeta = parseAllMetadata([
      { path: 'package.json', content: '{"name":"pnpm-app"}', language: 'json' },
      { path: 'pnpm-lock.yaml', content: 'lockfileVersion: 9', language: 'yaml' },
    ]);
    expect(pnpmMeta.packageManager).toBe('pnpm');

    const yarnMeta = parseAllMetadata([
      { path: 'package.json', content: '{"name":"yarn-app"}', language: 'json' },
      { path: 'yarn.lock', content: '# yarn lockfile v1', language: 'text' },
    ]);
    expect(yarnMeta.packageManager).toBe('yarn');

    const bunMeta = parseAllMetadata([
      { path: 'package.json', content: '{"name":"bun-app"}', language: 'json' },
      { path: 'bun.lockb', content: '', language: 'text' },
    ]);
    expect(bunMeta.packageManager).toBe('bun');
  });

  it('should detect package manager from a lockfile without package.json', () => {
    const pnpmMeta = parseAllMetadata([{ path: 'pnpm-lock.yaml', content: '', language: 'yaml' }]);
    expect(pnpmMeta.packageManager).toBe('pnpm');

    const npmMeta = parseAllMetadata([
      { path: 'package-lock.json', content: '', language: 'json' },
    ]);
    expect(npmMeta.packageManager).toBe('npm');

    const composerMeta = parseAllMetadata([
      { path: 'composer.lock', content: '', language: 'json' },
    ]);
    expect(composerMeta.packageManager).toBe('composer');

    const pubMeta = parseAllMetadata([{ path: 'pubspec.lock', content: '', language: 'yaml' }]);
    expect(pubMeta.packageManager).toBe('pub');
  });
});
