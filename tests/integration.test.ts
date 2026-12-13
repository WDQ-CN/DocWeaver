import path from 'path';
import fs from 'fs-extra';
import { execFileSync, spawnSync } from 'child_process';

const TEST_DIR = path.resolve(process.cwd(), 'tests/fixtures/integration-test');
const DIST_ENTRY = path.resolve(__dirname, '../dist/index.js');

function runCli(args: string[], env: NodeJS.ProcessEnv = process.env): string {
  return execFileSync(process.execPath, [DIST_ENTRY, ...args], {
    cwd: TEST_DIR,
    env,
    encoding: 'utf-8',
  });
}

beforeEach(() => {
  fs.ensureDirSync(TEST_DIR);
  fs.writeFileSync(
    path.join(TEST_DIR, 'package.json'),
    JSON.stringify({ name: 'int-test', version: '1.0.0', scripts: { start: 'node .' } }, null, 2),
  );
  fs.writeFileSync(path.join(TEST_DIR, 'index.ts'), 'export function main() { return 1; }');
  fs.writeFileSync(path.join(TEST_DIR, '.gitignore'), 'node_modules/\ndist/\n');
});

afterEach(() => {
  fs.removeSync(TEST_DIR);
});

describe('integration: docweaver init', () => {
  it('should generate README.md with MOCK mode', () => {
    const result = runCli(['init'], { ...process.env, DOCWEAVER_MOCK: 'true' });

    expect(result).toMatch(/生成|generated|README/i);

    const readmeExists =
      fs.existsSync(path.join(TEST_DIR, 'README.md')) ||
      fs.existsSync(path.join(TEST_DIR, 'README.docweaver.md'));
    expect(readmeExists).toBe(true);
  }, 30000);

  it('should print the package version', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf-8'));
    const result = runCli(['--version']).trim();

    expect(result).toBe(pkg.version);
  }, 30000);

  it('should print help when invoked without arguments', () => {
    const result = runCli([]);

    expect(result).toContain('Usage: docweaver');
  }, 30000);

  it('should report stale docs via diff --exit-code and clear after update', () => {
    const env = { ...process.env, DOCWEAVER_MOCK: 'true' };
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [DIST_ENTRY, ...args], {
        cwd: TEST_DIR,
        env,
        encoding: 'utf-8',
      });

    expect(run('diff', '--exit-code').status).not.toBe(0);

    execFileSync(process.execPath, [DIST_ENTRY, 'init'], { cwd: TEST_DIR, env });
    execFileSync(process.execPath, [DIST_ENTRY, 'update'], { cwd: TEST_DIR, env });

    expect(run('diff', '--exit-code').status).toBe(0);
  }, 60000);
});
