import path from 'path';
import os from 'os';
import fs from 'fs-extra';

const CONFIG_FILE = '.docweaverrc';

export interface DocWeaverConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

export function getLocalConfigPath(): string {
  return path.join(process.cwd(), CONFIG_FILE);
}

export function getGlobalConfigPath(): string {
  return path.join(os.homedir(), CONFIG_FILE);
}

const warnedConfigPaths = new Set<string>();

function readConfigFile(configPath: string): DocWeaverConfig {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(configPath, 'utf-8').replace(/^\uFEFF/, ''));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

    const raw = parsed as Record<string, unknown>;
    const config: DocWeaverConfig = {};
    if (typeof raw.apiKey === 'string' && raw.apiKey.trim()) config.apiKey = raw.apiKey.trim();
    if (typeof raw.baseUrl === 'string' && raw.baseUrl.trim()) config.baseUrl = raw.baseUrl.trim();
    if (typeof raw.model === 'string' && raw.model.trim()) config.model = raw.model.trim();
    return config;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT' && !warnedConfigPaths.has(configPath)) {
      warnedConfigPaths.add(configPath);
      console.warn(`⚠️ 无法解析配置文件 ${configPath}，已忽略`);
    }
    return {};
  }
}

function readRawConfigObject(configPath: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(configPath, 'utf-8').replace(/^\uFEFF/, ''));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function readConfigLayers(): { global: DocWeaverConfig; project: DocWeaverConfig } {
  return {
    global: readConfigFile(getGlobalConfigPath()),
    project: readConfigFile(getLocalConfigPath()),
  };
}

export function readConfig(options: { globalOnly?: boolean } = {}): DocWeaverConfig {
  if (options.globalOnly) {
    return readConfigFile(getGlobalConfigPath());
  }
  // 优先级：项目配置覆盖用户级配置；环境变量在调用侧优先于两者
  return {
    ...readConfigFile(getGlobalConfigPath()),
    ...readConfigFile(getLocalConfigPath()),
  };
}

export function writeConfig(config: DocWeaverConfig, options: { global?: boolean } = {}): void {
  const configPath = options.global ? getGlobalConfigPath() : getLocalConfigPath();
  // 保留文件中未知/自定义键，避免写配置时丢数据
  const existing = readRawConfigObject(configPath);
  const merged = { ...existing, ...config };
  const tempPath = `${configPath}.${process.pid}.tmp`;

  try {
    fs.writeFileSync(tempPath, JSON.stringify(merged, null, 2) + '\n', {
      encoding: 'utf-8',
      mode: 0o600,
    });
    fs.moveSync(tempPath, configPath, { overwrite: true });
  } catch (err) {
    try {
      fs.removeSync(tempPath);
    } catch {
      // 清理临时文件失败不掩盖原始错误
    }
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`无法写入配置文件 ${configPath}: ${message}`);
  }

  // 文件已存在时 mode 不生效，显式收紧权限（Windows 上为 no-op）
  try {
    fs.chmodSync(configPath, 0o600);
  } catch {
    // 某些平台不支持 chmod，忽略
  }
}
