import { configCommand } from '../src/cli/config';
import { readConfig, writeConfig } from '../src/utils/config';
import fs from 'fs-extra';
import path from 'path';
import os from 'os';

const tmpDir = path.join(__dirname, 'fixtures', 'config-test');
const homeDir = path.join(tmpDir, 'home');
const origCwd = process.cwd();

describe('cli/config', () => {
  let logSpy: jest.SpyInstance;

  beforeAll(() => {
    fs.ensureDirSync(tmpDir);
    fs.ensureDirSync(homeDir);
    jest.spyOn(os, 'homedir').mockReturnValue(homeDir);
  });

  afterAll(() => {
    jest.restoreAllMocks();
    process.chdir(origCwd);
    fs.removeSync(tmpDir);
  });

  beforeEach(() => {
    // 清理本地与全局配置确保测试隔离
    fs.removeSync(path.join(tmpDir, '.docweaverrc'));
    fs.removeSync(path.join(homeDir, '.docweaverrc'));
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
    process.chdir(origCwd);
  });

  // --- readConfig ---

  it('readConfig: should return empty object when no .docweaverrc', () => {
    process.chdir(tmpDir);
    expect(readConfig()).toEqual({});
  });

  it('readConfig: should read valid .docweaverrc', () => {
    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      JSON.stringify({ apiKey: 'sk-test1234', model: 'gpt-4o' }),
      'utf-8',
    );
    process.chdir(tmpDir);
    const result = readConfig();
    expect(result.apiKey).toBe('sk-test1234');
    expect(result.model).toBe('gpt-4o');
  });

  it('readConfig: should return empty object for malformed JSON', () => {
    fs.writeFileSync(path.join(tmpDir, '.docweaverrc'), '{invalid json!!!', 'utf-8');
    process.chdir(tmpDir);
    expect(readConfig()).toEqual({});
  });

  it('writeConfig: should clean up the temp file when the move fails', () => {
    process.chdir(tmpDir);
    const moveSpy = jest.spyOn(fs, 'moveSync').mockImplementationOnce(() => {
      throw new Error('move failed');
    });
    const tempPath = path.join(tmpDir, `.docweaverrc.${process.pid}.tmp`);

    try {
      expect(() => writeConfig({ apiKey: 'sk-test' })).toThrow('move failed');
      expect(fs.existsSync(tempPath)).toBe(false);
    } finally {
      moveSpy.mockRestore();
    }
  });

  it('writeConfig: should preserve unknown keys in the config file', () => {
    process.chdir(tmpDir);
    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      JSON.stringify({ apiKey: 'sk-old', customFlag: true }),
      'utf-8',
    );

    writeConfig({ model: 'new-model' });

    const parsed = JSON.parse(fs.readFileSync(path.join(tmpDir, '.docweaverrc'), 'utf-8'));
    expect(parsed.apiKey).toBe('sk-old');
    expect(parsed.customFlag).toBe(true);
    expect(parsed.model).toBe('new-model');
  });

  it('readConfig: should ignore non-object JSON and non-string fields', () => {
    fs.writeFileSync(path.join(tmpDir, '.docweaverrc'), '"just a string"', 'utf-8');
    process.chdir(tmpDir);
    expect(readConfig()).toEqual({});

    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      JSON.stringify({ apiKey: 123, model: { name: 'x' }, baseUrl: 'https://api.example.com' }),
      'utf-8',
    );
    const result = readConfig();
    expect(result.apiKey).toBeUndefined();
    expect(result.model).toBeUndefined();
    expect(result.baseUrl).toBe('https://api.example.com');
  });

  it('readConfig: should ignore array JSON', () => {
    fs.writeFileSync(path.join(tmpDir, '.docweaverrc'), '["sk-abc"]', 'utf-8');
    process.chdir(tmpDir);
    expect(readConfig()).toEqual({});
  });

  it('readConfig: should tolerate a UTF-8 BOM', () => {
    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      '\uFEFF' + JSON.stringify({ apiKey: 'sk-bom-key-123456' }),
      'utf-8',
    );
    process.chdir(tmpDir);
    expect(readConfig().apiKey).toBe('sk-bom-key-123456');
  });

  // --- writeConfig ---

  it('writeConfig: should write new config file', () => {
    process.chdir(tmpDir);
    writeConfig({ apiKey: 'sk-new' });
    const parsed = JSON.parse(fs.readFileSync(path.join(tmpDir, '.docweaverrc'), 'utf-8'));
    expect(parsed.apiKey).toBe('sk-new');
    // 原子写入不应残留临时文件
    expect(fs.readdirSync(tmpDir).some((name) => name.endsWith('.tmp'))).toBe(false);
  });

  it('writeConfig: should merge with existing config', () => {
    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      JSON.stringify({ model: 'gpt-4o' }),
      'utf-8',
    );
    process.chdir(tmpDir);
    writeConfig({ apiKey: 'sk-merge' });
    const parsed = JSON.parse(fs.readFileSync(path.join(tmpDir, '.docweaverrc'), 'utf-8'));
    expect(parsed.apiKey).toBe('sk-merge');
    expect(parsed.model).toBe('gpt-4o');
  });

  it('writeConfig: should restrict file permissions on POSIX', () => {
    process.chdir(tmpDir);
    writeConfig({ apiKey: 'sk-perm' });
    if (process.platform !== 'win32') {
      const mode = fs.statSync(path.join(tmpDir, '.docweaverrc')).mode & 0o777;
      expect(mode).toBe(0o600);
    }
  });

  it('readConfig: should merge global and project config with project priority', () => {
    fs.writeFileSync(
      path.join(homeDir, '.docweaverrc'),
      JSON.stringify({ apiKey: 'global-key', model: 'global-model' }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      JSON.stringify({ apiKey: 'local-key' }),
      'utf-8',
    );
    process.chdir(tmpDir);

    const merged = readConfig();
    expect(merged.apiKey).toBe('local-key');
    expect(merged.model).toBe('global-model');
  });

  it('readConfig: should not let empty local values shadow global config', () => {
    fs.writeFileSync(
      path.join(homeDir, '.docweaverrc'),
      JSON.stringify({ apiKey: 'global-key', model: 'global-model' }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      JSON.stringify({ apiKey: '   ', model: '' }),
      'utf-8',
    );
    process.chdir(tmpDir);

    const merged = readConfig();
    expect(merged.apiKey).toBe('global-key');
    expect(merged.model).toBe('global-model');
  });

  it('writeConfig: should write user-level config when global option is set', () => {
    process.chdir(tmpDir);
    writeConfig({ apiKey: 'sk-global' }, { global: true });

    expect(fs.existsSync(path.join(tmpDir, '.docweaverrc'))).toBe(false);
    const parsed = JSON.parse(fs.readFileSync(path.join(homeDir, '.docweaverrc'), 'utf-8'));
    expect(parsed.apiKey).toBe('sk-global');
  });

  it('configCommand: should save global config with --global', async () => {
    process.chdir(tmpDir);
    await configCommand({ setKey: 'sk-gg', global: true });

    const parsed = JSON.parse(fs.readFileSync(path.join(homeDir, '.docweaverrc'), 'utf-8'));
    expect(parsed.apiKey).toBe('sk-gg');
    expect(fs.existsSync(path.join(tmpDir, '.docweaverrc'))).toBe(false);
  });

  it('configCommand: should save model and base url', async () => {
    process.chdir(tmpDir);
    await configCommand({
      setModel: 'deepseek-chat',
      setBaseUrl: 'https://api.deepseek.com/v1',
    });

    const parsed = JSON.parse(fs.readFileSync(path.join(tmpDir, '.docweaverrc'), 'utf-8'));
    expect(parsed.model).toBe('deepseek-chat');
    expect(parsed.baseUrl).toBe('https://api.deepseek.com/v1');
  });

  it('configCommand: should reject invalid base urls', async () => {
    process.chdir(tmpDir);

    await expect(configCommand({ setBaseUrl: 'not-a-url' })).rejects.toThrow(/无效的 Base URL/);
    expect(fs.existsSync(path.join(tmpDir, '.docweaverrc'))).toBe(false);
  });

  it('configCommand: should reject empty configuration values', async () => {
    process.chdir(tmpDir);

    await expect(configCommand({ setKey: '   ' })).rejects.toThrow(/API Key 不能为空/);
    await expect(configCommand({ setModel: '' })).rejects.toThrow(/模型名称不能为空/);
    await expect(configCommand({ setBaseUrl: '  ' })).rejects.toThrow(/Base URL 不能为空/);
    expect(fs.existsSync(path.join(tmpDir, '.docweaverrc'))).toBe(false);
  });

  it('configCommand: should reject non-http base urls', async () => {
    process.chdir(tmpDir);

    await expect(configCommand({ setBaseUrl: 'ftp://example.com' })).rejects.toThrow(
      /http 或 https/,
    );
  });

  it('configCommand: should show only global config with --global', async () => {
    fs.writeFileSync(
      path.join(homeDir, '.docweaverrc'),
      JSON.stringify({ apiKey: 'sk-global-12345678' }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      JSON.stringify({ apiKey: 'sk-local-87654321' }),
      'utf-8',
    );
    process.chdir(tmpDir);

    await configCommand({ global: true });

    const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(output).toContain('sk-g****5678');
    expect(output).not.toContain('87654321');
  });

  // --- configCommand ---

  it('configCommand: should mask API key in output', async () => {
    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      JSON.stringify({ apiKey: 'sk-abcdefgh12345678' }),
      'utf-8',
    );
    process.chdir(tmpDir);
    await configCommand({});
    const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(output).toContain('sk-a****5678');
    expect(output).not.toContain('abcdefgh12345678');
  });

  it('configCommand: should mask short API key completely', async () => {
    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      JSON.stringify({ apiKey: 'short' }),
      'utf-8',
    );
    process.chdir(tmpDir);
    await configCommand({});
    const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(output).toContain('****');
    expect(output).not.toContain('"short"');
  });

  it('configCommand: should fully mask medium-length keys', async () => {
    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      JSON.stringify({ apiKey: 'sk-1234567' }),
      'utf-8',
    );
    process.chdir(tmpDir);
    await configCommand({});
    const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(output).toContain('****');
    expect(output).not.toContain('sk-1234567');
  });

  it('configCommand: should mask credentials embedded in base URL', async () => {
    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      JSON.stringify({ baseUrl: 'https://user:secret@api.example.com/v1' }),
      'utf-8',
    );
    process.chdir(tmpDir);
    await configCommand({});
    const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(output).toContain('https://****@api.example.com/v1');
    expect(output).not.toContain('secret');
  });

  it('configCommand: should mention environment overrides', async () => {
    const originalKey = process.env.DOCWEAVER_API_KEY;
    process.env.DOCWEAVER_API_KEY = 'sk-env-123456789';
    process.chdir(tmpDir);

    try {
      await configCommand({});
      const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).toContain('环境变量将覆盖文件配置');
      expect(output).toContain('DOCWEAVER_API_KEY');
    } finally {
      if (originalKey === undefined) delete process.env.DOCWEAVER_API_KEY;
      else process.env.DOCWEAVER_API_KEY = originalKey;
    }
  });

  it('configCommand: should show the masked effective value from environment', async () => {
    const originalKey = process.env.DOCWEAVER_API_KEY;
    process.env.DOCWEAVER_API_KEY = 'sk-env-123456789';
    process.chdir(tmpDir);

    try {
      await configCommand({});
      const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).toContain('sk-e****6789');
      expect(output).toContain('apiKey=env');
      expect(output).not.toContain('sk-env-123456789');
    } finally {
      if (originalKey === undefined) delete process.env.DOCWEAVER_API_KEY;
      else process.env.DOCWEAVER_API_KEY = originalKey;
    }
  });

  it('configCommand: environment values should override file values in display', async () => {
    const originalKey = process.env.DOCWEAVER_API_KEY;
    process.env.DOCWEAVER_API_KEY = 'sk-env-123456789';
    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      JSON.stringify({ apiKey: 'sk-local-987654321', model: 'file-model' }),
      'utf-8',
    );
    process.chdir(tmpDir);

    try {
      await configCommand({});
      const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).toContain('sk-e****6789');
      expect(output).not.toContain('sk-l****4321');
      expect(output).toContain('apiKey=env');
      expect(output).toContain('model=project');
    } finally {
      if (originalKey === undefined) delete process.env.DOCWEAVER_API_KEY;
      else process.env.DOCWEAVER_API_KEY = originalKey;
    }
  });

  it('configCommand: should report where each value comes from', async () => {
    fs.writeFileSync(
      path.join(homeDir, '.docweaverrc'),
      JSON.stringify({ model: 'global-model' }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(tmpDir, '.docweaverrc'),
      JSON.stringify({ apiKey: 'sk-local-123456789' }),
      'utf-8',
    );
    process.chdir(tmpDir);

    await configCommand({});

    const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(output).toContain('配置来源');
    expect(output).toContain('apiKey=project');
    expect(output).toContain('model=global');
  });

  it('configCommand: should omit sources when nothing is configured', async () => {
    process.chdir(tmpDir);

    await configCommand({});

    const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(output).not.toContain('配置来源');
    expect(output).toContain('尚未配置任何值');
  });
});
