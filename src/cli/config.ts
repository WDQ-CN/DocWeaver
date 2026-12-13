import {
  readConfig,
  readConfigLayers,
  writeConfig,
  DocWeaverConfig,
  getGlobalConfigPath,
  getLocalConfigPath,
} from '../utils/config';

function maskApiKey(key: string): string {
  if (key.length <= 12) return '****';
  return key.slice(0, 4) + '****' + key.slice(-4);
}

function maskUrlCredentials(url: string): string {
  return url.replace(/\/\/[^/@\s]+@/, '//****@');
}

export async function configCommand(options: {
  setKey?: string;
  setModel?: string;
  setBaseUrl?: string;
  global?: boolean;
}): Promise<void> {
  const config: DocWeaverConfig = {};

  if (options.setKey !== undefined) {
    const apiKey = options.setKey.trim();
    if (!apiKey) throw new Error('API Key 不能为空');
    config.apiKey = apiKey;
  }
  if (options.setModel !== undefined) {
    const model = options.setModel.trim();
    if (!model) throw new Error('模型名称不能为空');
    config.model = model;
  }
  if (options.setBaseUrl !== undefined) {
    const baseUrl = options.setBaseUrl.trim();
    if (!baseUrl) throw new Error('Base URL 不能为空');
    let parsed: URL;
    try {
      parsed = new URL(baseUrl);
    } catch {
      throw new Error(`无效的 Base URL: ${options.setBaseUrl}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Base URL 必须使用 http 或 https 协议');
    }
    config.baseUrl = baseUrl;
  }

  if (Object.keys(config).length > 0) {
    writeConfig(config, { global: options.global });
    const target = options.global ? getGlobalConfigPath() : getLocalConfigPath();
    console.log(`✅ 配置已保存到 ${target}`);
    console.log(
      options.global
        ? process.platform === 'win32'
          ? '⚠️  全局配置包含 API 密钥，请确保用户目录访问权限受控。'
          : '⚠️  全局配置包含 API 密钥，文件权限已限制为仅当前用户可读写 (0600)。'
        : '⚠️  .docweaverrc 包含 API 密钥，请勿提交到版本控制系统。建议将 .docweaverrc 添加到 .gitignore。',
    );
  } else {
    const envMap = {
      apiKey: 'DOCWEAVER_API_KEY',
      baseUrl: 'DOCWEAVER_BASE_URL',
      model: 'DOCWEAVER_MODEL',
    } as const;

    const current = readConfig({ globalOnly: options.global });
    const display: Record<string, unknown> = { ...current };
    // 展示实际生效值：环境变量覆盖文件配置
    for (const key of ['apiKey', 'baseUrl', 'model'] as const) {
      const value = process.env[envMap[key]]?.trim();
      if (value) display[key] = value;
    }
    if (typeof display.apiKey === 'string') {
      display.apiKey = maskApiKey(display.apiKey);
    }
    if (typeof display.baseUrl === 'string') {
      display.baseUrl = maskUrlCredentials(display.baseUrl);
    }
    console.log(JSON.stringify(display, null, 2));
    if (Object.keys(display).length === 0) {
      console.log('ℹ️  尚未配置任何值，可使用 `docweaver config --set-key <key>` 开始。');
    }

    const layers = readConfigLayers();
    const projectLayer: DocWeaverConfig = options.global ? {} : layers.project;

    const sources: string[] = [];
    for (const key of ['apiKey', 'baseUrl', 'model'] as const) {
      let source = '';
      if (process.env[envMap[key]]?.trim()) source = 'env';
      else if (projectLayer[key]) source = 'project';
      else if (layers.global[key]) source = 'global';
      if (source) sources.push(`${key}=${source}`);
    }
    if (sources.length > 0) {
      console.log(`ℹ️  配置来源: ${sources.join(', ')}`);
    }

    const envOverrides = [envMap.apiKey, envMap.baseUrl, envMap.model].filter((name) =>
      Boolean(process.env[name]?.trim()),
    );
    if (envOverrides.length > 0) {
      console.log(`ℹ️  环境变量将覆盖文件配置: ${envOverrides.join(', ')}`);
    }
  }
}
