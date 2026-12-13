import { truncateSnippetsByPriority } from '../src/utils/truncate';
import { ScanFileItem } from '../src/types/context';

function makeFile(path: string, content: string): ScanFileItem {
  return { path, content, language: 'typescript' };
}

describe('truncateSnippetsByPriority', () => {
  const files: ScanFileItem[] = [
    makeFile('src/index.ts', 'entry file content here'), // P1
    makeFile('src/app.ts', 'another entry'), // P1
    makeFile('src/routes/users.ts', 'router.get("/users", handler)'), // P2
    makeFile('src/api/auth.ts', 'POST /login handler'), // P2
    makeFile('package.json', '{"name":"test"}'), // P3
    makeFile('.env.example', 'PORT=3000'), // P3
    makeFile('src/models/user.ts', 'export class User { ... }'), // P4
    makeFile('src/types/index.ts', 'export interface IUser {}'), // P4
    makeFile('src/utils/helper.ts', 'export function helper() {}'), // P5
    makeFile('src/components/Button.tsx', 'export const Button'), // P5
    makeFile('tests/app.test.ts', 'describe("app", () => {})'), // P5
  ];

  it('should keep high priority files when budget is tight', () => {
    // Budget is very low, only a few files should be kept
    const result = truncateSnippetsByPriority(files, 50);

    const keptPaths = result.snippets.map((f) => f.path);
    expect(keptPaths).toContain('src/index.ts');
    expect(keptPaths).toContain('src/app.ts');
    // P5 files should be dropped
    expect(keptPaths).not.toContain('src/utils/helper.ts');
    expect(keptPaths).not.toContain('tests/app.test.ts');
  });

  it('should stay within budget', () => {
    const budget = 30;
    const result = truncateSnippetsByPriority(files, budget);
    expect(result.totalTokens).toBeLessThanOrEqual(budget);
  });

  it('should keep at least one file even if over budget', () => {
    const result = truncateSnippetsByPriority(files, 1);
    expect(result.snippets.length).toBeGreaterThanOrEqual(1);
  });

  it('should truncate first file content when it alone exceeds budget', () => {
    const bigContent = Array.from({ length: 50 }, () => 'word '.repeat(20)).join('\n');
    const bigFile = makeFile('src/index.ts', bigContent);
    const result = truncateSnippetsByPriority([bigFile], 10);
    expect(result.snippets.length).toBe(1);
    // 截断后内容应短于原始内容
    expect(result.snippets[0].content.length).toBeLessThan(bigContent.length);
  });

  it('should keep fitting lines from an oversized file', () => {
    const content = 'ok\n' + 'x'.repeat(10000);
    const result = truncateSnippetsByPriority([makeFile('src/index.ts', content)], 5);

    expect(result.snippets).toHaveLength(1);
    expect(result.snippets[0].content).toBe('ok');
  });

  it('should keep smaller lower-priority files when a high-priority file is oversized', () => {
    const big = makeFile('src/index.ts', 'x'.repeat(10000));
    const small = makeFile('src/routes/a.ts', 'a');
    const result = truncateSnippetsByPriority([big, small], 100);

    const paths = result.snippets.map((f) => f.path);
    expect(paths).toContain('src/routes/a.ts');
    expect(paths).not.toContain('src/index.ts');
    expect(result.totalTokens).toBeLessThanOrEqual(100);
  });

  it('should keep a truncated prefix of an oversized high-priority file', () => {
    const bigContent = Array.from({ length: 50 }, (_, i) => `line ${i} ` + 'x'.repeat(20)).join(
      '\n',
    );
    const big = makeFile('src/index.ts', bigContent);
    const small = makeFile('src/routes/a.ts', 'a');
    const result = truncateSnippetsByPriority([big, small], 700);

    const paths = result.snippets.map((f) => f.path);
    const keptBig = result.snippets.find((f) => f.path === 'src/index.ts');

    expect(paths).toContain('src/index.ts');
    expect(paths).toContain('src/routes/a.ts');
    expect(keptBig?.content.length).toBeLessThan(bigContent.length);
    expect(result.totalTokens).toBeLessThanOrEqual(700);
  });

  it('should mark a truncated prefix when the budget allows', () => {
    const bigContent = Array.from({ length: 200 }, () => 'word '.repeat(12)).join('\n');
    const result = truncateSnippetsByPriority([makeFile('src/index.ts', bigContent)], 700);

    expect(result.snippets).toHaveLength(1);
    expect(result.snippets[0].content).toContain('... truncated ...');
    expect(result.totalTokens).toBeLessThanOrEqual(700);
  });

  it('should skip a partial file when only an over-budget first line fits', () => {
    const big = makeFile('src/index.ts', 'x'.repeat(10000));
    const small = makeFile('src/routes/a.ts', 'a');
    const result = truncateSnippetsByPriority([big, small], 600);

    const paths = result.snippets.map((f) => f.path);
    expect(paths).not.toContain('src/index.ts');
    expect(paths).toContain('src/routes/a.ts');
  });

  it('should skip a partial file whose truncation is only whitespace', () => {
    const blank = makeFile('src/index.ts', '\n'.repeat(2000));
    const small = makeFile('src/app.ts', 'export const a = 1;');
    const result = truncateSnippetsByPriority([blank, small], 600);

    const keptBlank = result.snippets.find((f) => f.path === 'src/index.ts');
    expect(keptBlank?.content.trim() ?? '').toBe('');
  });

  it('should classify config files case-insensitively', () => {
    const files = [
      makeFile('DOCKERFILE', 'x'),
      makeFile('Cargo.TOML', 'y'),
      makeFile('Pipfile', 'p'),
      makeFile('requirements.txt', 'r'),
      makeFile('pom.xml', 'z'),
      makeFile('build.gradle.kts', 'g'),
      makeFile('src/a.ts', 'w'),
    ];
    const paths = truncateSnippetsByPriority(files, 1000).snippets.map((f) => f.path);

    expect(paths.indexOf('DOCKERFILE')).toBeLessThan(paths.indexOf('src/a.ts'));
    expect(paths.indexOf('Cargo.TOML')).toBeLessThan(paths.indexOf('src/a.ts'));
    expect(paths.indexOf('Pipfile')).toBeLessThan(paths.indexOf('src/a.ts'));
    expect(paths.indexOf('requirements.txt')).toBeLessThan(paths.indexOf('src/a.ts'));
    expect(paths.indexOf('pom.xml')).toBeLessThan(paths.indexOf('src/a.ts'));
    expect(paths.indexOf('build.gradle.kts')).toBeLessThan(paths.indexOf('src/a.ts'));
  });

  it('should classify entry files across ecosystems as P1', () => {
    const files = [
      makeFile('src/main.rs', 'x'),
      makeFile('src/index.ts', 'y'),
      makeFile('src/utils/helper.ts', 'z'),
    ];
    const paths = truncateSnippetsByPriority(files, 2).snippets.map((f) => f.path);

    expect(paths).toEqual(['src/main.rs', 'src/index.ts']);
  });

  it('should recognize additional config variants', () => {
    const files = [
      makeFile('settings.gradle.kts', 's'),
      makeFile('gradle.properties', 'g'),
      makeFile('requirements-dev.txt', 'r'),
      makeFile('tsconfig.build.json', 't'),
      makeFile('environment.yml', 'e'),
      makeFile('.tool-versions', 'nodejs 20'),
      makeFile('.ignore', 'dist'),
      makeFile('src/utils/helper.ts', 'a'),
    ];
    const paths = truncateSnippetsByPriority(files, 1000).snippets.map((f) => f.path);

    for (const config of [
      'settings.gradle.kts',
      'gradle.properties',
      'requirements-dev.txt',
      'tsconfig.build.json',
      'environment.yml',
      '.tool-versions',
      '.ignore',
    ]) {
      expect(paths.indexOf(config)).toBeLessThan(paths.indexOf('src/utils/helper.ts'));
    }
  });

  it('should sort by priority (P1 first)', () => {
    const result = truncateSnippetsByPriority(files, 500);
    const firstPath = result.snippets[0].path;
    // First file should be a P1 entry file
    expect(['src/index.ts', 'src/app.ts']).toContain(firstPath);
  });

  it('should include config files before models', () => {
    const result = truncateSnippetsByPriority(files, 500);
    const paths = result.snippets.map((f) => f.path);
    expect(paths).toContain('package.json');
    expect(paths).toContain('src/models/user.ts');
    const pkgIdx = paths.indexOf('package.json');
    const modelIdx = paths.indexOf('src/models/user.ts');
    expect(pkgIdx).toBeLessThan(modelIdx);
  });
});
