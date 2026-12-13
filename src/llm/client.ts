import { MOCK_RESPONSE } from './mock-response';
import { LLM } from '../config';
import { readConfig } from '../utils/config';
import { envPositiveInt } from '../utils/env';

let _openaiModule: typeof import('openai') | null = null;

async function getOpenAI(): Promise<typeof import('openai')> {
  if (!_openaiModule) {
    _openaiModule = await import('openai');
  }
  return _openaiModule;
}

interface ApiError {
  status?: number;
  code?: string;
  message?: string;
  name?: string;
}

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1000;
const REQUEST_TIMEOUT_MS = 60000;

const NETWORK_ERROR_CODES = new Set([
  'ENOTFOUND',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EAI_AGAIN',
]);

const RETRYABLE_NETWORK_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN']);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTimeoutError(error: ApiError): boolean {
  return error.name === 'APIConnectionTimeoutError' || /timed?\s*out/i.test(error.message ?? '');
}

export async function generateDocs(systemPrompt: string, userPrompt: string): Promise<string> {
  if (process.env.DOCWEAVER_MOCK === 'true') {
    return MOCK_RESPONSE;
  }

  // 优先级：环境变量 > .docweaverrc > 默认值
  const fileConfig = readConfig();
  const apiKey = (process.env.DOCWEAVER_API_KEY || fileConfig.apiKey || '').trim();
  if (!apiKey) {
    throw new Error(
      '未配置 API Key。请通过以下方式配置：\n' +
        '  docweaver config --set-key YOUR_API_KEY\n' +
        '  或设置环境变量 DOCWEAVER_API_KEY',
    );
  }

  const baseURL = (
    process.env.DOCWEAVER_BASE_URL ||
    fileConfig.baseUrl ||
    LLM.DEFAULT_BASE_URL
  ).trim();
  const model = (process.env.DOCWEAVER_MODEL || fileConfig.model || LLM.DEFAULT_MODEL).trim();

  try {
    const parsed = new URL(baseURL);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('unsupported protocol');
    }
  } catch {
    throw new Error(`无效的 Base URL: ${baseURL}`);
  }

  const { OpenAI } = await getOpenAI();
  const client = new OpenAI({ baseURL, apiKey });
  const maxRetries = envPositiveInt('DOCWEAVER_MAX_RETRIES', MAX_RETRIES);
  const timeoutMs = envPositiveInt('DOCWEAVER_TIMEOUT_MS', REQUEST_TIMEOUT_MS);

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await client.chat.completions.create(
        {
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: LLM.TEMPERATURE,
        },
        { timeout: timeoutMs },
      );

      const content = response.choices?.[0]?.message?.content || '';
      // 空响应通常是上游抖动，按可重试处理
      if (!content.trim()) {
        if (attempt < maxRetries) {
          await sleep(RETRY_DELAY_MS * attempt);
          continue;
        }
        throw new Error('LLM 返回了空内容，请检查模型或提示词');
      }
      return content;
    } catch (err: unknown) {
      const error: ApiError =
        err !== null && typeof err === 'object' ? (err as ApiError) : { message: String(err) };

      // 仅在可重试错误时继续（限流、5xx、408、超时、瞬时网络错误）
      const timedOut = isTimeoutError(error);
      const isRetryable =
        timedOut ||
        error.status === 429 ||
        error.status === 408 ||
        (typeof error.status === 'number' && error.status >= 500) ||
        (typeof error.code === 'string' && RETRYABLE_NETWORK_CODES.has(error.code));
      if (isRetryable && attempt < maxRetries) {
        await sleep(RETRY_DELAY_MS * attempt);
        continue;
      }

      // 所有尝试完毕后抛出具体错误
      if (error.status === 401 || error.status === 403) {
        throw new Error('API Key 无效或权限不足，请检查配置');
      }
      if (error.status === 429) {
        throw new Error('API 速率限制，请稍后重试');
      }
      if (timedOut || error.status === 408) {
        throw new Error(`API 请求超时（${timeoutMs}ms），请检查网络或调大 DOCWEAVER_TIMEOUT_MS`);
      }
      if (error.code && NETWORK_ERROR_CODES.has(error.code)) {
        throw new Error(`无法连接到 API 服务: ${baseURL}`);
      }
      if (typeof error.message === 'string' && error.message.includes('context_length')) {
        throw new Error('请求内容过长，请尝试减少分析的文件数量');
      }
      if (typeof error.status === 'number' && error.status >= 500) {
        throw new Error('API 服务暂时不可用，请稍后重试');
      }
      if (error.status === 400) {
        throw new Error('请求参数有误，请检查模型名称或 API 配置');
      }
      const errMsg = typeof error.message === 'string' ? error.message : '未知错误';
      throw new Error(`LLM 调用失败: ${errMsg}`);
    }
  }

  throw new Error('LLM 调用失败: 超过最大重试次数');
}
