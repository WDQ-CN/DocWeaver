const REDACTED = '[REDACTED_SECRET]';

// 允许 aws_secret_access_key、db_password 等带前缀的键名；匹配从秘密词开始，前缀原样保留。
// 前缀长度设上限，避免长下划线串触发回溯爆炸。
const SECRET_KEY_PATTERN =
  '[A-Za-z0-9_.-]{0,64}(?:accountkey|client_secret|clientsecret|refresh_token|refreshtoken|private_key|privatekey|access_key|accesskey|secret_key|secretkey|auth_token|authtoken|api_key|apikey|password|passwd|secret|token|pwd)';

const QUOTED_SECRET_ASSIGNMENT = new RegExp(
  `(?<![A-Za-z0-9])(["']?${SECRET_KEY_PATTERN}["']?\\s*(?::|=)(?!=)\\s*)(["'])(?!\\[REDACTED)([^"']*)(["'])`,
  'gi',
);
const QUOTED_KEY_SECRET_ASSIGNMENT = new RegExp(
  `(["']${SECRET_KEY_PATTERN}["']\\s*(?::|=)(?!=)\\s*)(?!["'\\[])(\\S.*)`,
  'gi',
);
const SECRET_ASSIGNMENT = new RegExp(
  `(?<![A-Za-z0-9])(${SECRET_KEY_PATTERN}\\s*(?::|=)(?!=)\\s*)(?!["'])(?!\\[REDACTED)(?!(?:string|number|boolean|unknown|any|never|undefined|null|object|record|array|promise|str|int|float|bool|bytes|dict|list|tuple|set|optional|union|callable|sequence|mapping|none)\\b)\\S.*`,
  'gi',
);

const PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  // AWS Access Key
  { pattern: /AKIA[0-9A-Z]{16}/g, replacement: REDACTED },
  // OpenAI / Anthropic 等 sk- 前缀密钥（允许 sk-proj-、sk-ant- 等分段；避免误伤 risk-xxx 等单词）
  { pattern: /(?<![A-Za-z0-9_-])sk-[a-zA-Z0-9_-]{20,}/g, replacement: REDACTED },
  // Private keys (完整块优先，仅有头部也匹配；tempered 匹配避免跨块回溯)
  {
    pattern:
      /-----BEGIN\s+(?:RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY-----((?:(?!-----BEGIN)[\s\S])*?)-----END\s+(?:RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY-----/g,
    replacement: REDACTED,
  },
  {
    pattern: /-----BEGIN\s+(?:RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY-----/g,
    replacement: REDACTED,
  },
  // GitHub Token (ghp_, github_pat_, gho_, ghs_, ghr_)
  { pattern: /gh[pousr]_[a-zA-Z0-9]{36,}/g, replacement: REDACTED },
  { pattern: /github_pat_[a-zA-Z0-9]{22}_[a-zA-Z0-9]{59,}/g, replacement: REDACTED },
  // GitLab Token
  { pattern: /glpat-[a-zA-Z0-9\-_]{20,}/g, replacement: REDACTED },
  // npm Token
  { pattern: /npm_[a-zA-Z0-9]{36,}/g, replacement: REDACTED },
  // PyPI Token
  { pattern: /pypi-[a-zA-Z0-9\-_]{50,}/g, replacement: REDACTED },
  // Google OAuth Client Secret
  { pattern: /GOCSPX-[a-zA-Z0-9\-_]{20,}/g, replacement: REDACTED },
  // SendGrid API Key
  {
    pattern: /SG\.[a-zA-Z0-9\-_]{20,}\.[a-zA-Z0-9\-_]{20,}/g,
    replacement: REDACTED,
  },
  // Hugging Face Token
  { pattern: /\bhf_[a-zA-Z0-9]{30,}/g, replacement: REDACTED },
  // Shopify Token
  { pattern: /\bshp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}\b/g, replacement: REDACTED },
  // DigitalOcean Token
  { pattern: /\bdop_v1_[a-f0-9]{64}\b/g, replacement: REDACTED },
  // Telegram Bot Token
  { pattern: /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/g, replacement: REDACTED },
  // Slack Token
  { pattern: /xox[bpars]-[a-zA-Z0-9\-]{10,}/g, replacement: REDACTED },
  // Google API Key
  { pattern: /AIzaSy[a-zA-Z0-9_\-]{33}/g, replacement: REDACTED },
  // Stripe Key
  {
    pattern: /(?:sk|pk|rk)_(?:live|test)_[a-zA-Z0-9]{20,}/g,
    replacement: REDACTED,
  },
  // Database connection strings (支持 URL 编码字符如 %40；分支互斥避免回溯爆炸)
  {
    pattern:
      /(?:mysql|postgres(?:ql)?|mongodb(?:\+srv)?|redis):\/\/(?:%[0-9a-fA-F]{2}|[^\s"'@%])+@(?:%[0-9a-fA-F]{2}|[^\s"'%])+/gi,
    replacement: REDACTED,
  },
  // Bearer JWT Token (3段式，允许 = padding)
  {
    pattern: /bearer\s+[a-zA-Z0-9_\-]+\.[a-zA-Z0-9_\-]+\.[a-zA-Z0-9_\-=]+/gi,
    replacement: 'bearer ' + REDACTED,
  },
  // 裸 JWT Token (无 Bearer 前缀)
  { pattern: /eyJ[a-zA-Z0-9_\-]+\.eyJ[a-zA-Z0-9_\-]+\.[a-zA-Z0-9_\-=]+/g, replacement: REDACTED },
  // 带引号值的密钥赋值（JSON/YAML/TOML），保留键与值的引号
  {
    pattern: QUOTED_SECRET_ASSIGNMENT,
    replacement: '$1$2' + REDACTED + '$4',
  },
  // XML 风格凭据（保留标签名）
  {
    pattern:
      /(<(?:password|passwd|secret|token|apikey|api_?key|accountkey|client_secret)[^>]*>)([^<]*)(<\/[^>]+>)/gi,
    replacement: '$1' + REDACTED + '$3',
  },
  // 引号键 + 非引号值（如 YAML `'password': hunter2`）
  {
    pattern: QUOTED_KEY_SECRET_ASSIGNMENT,
    replacement: '$1' + REDACTED,
  },
  // HTTP(S)/Git/FTP/消息队列等 URL 中的 Basic 凭据（保留用户名与主机）
  {
    pattern: /((?:https?|git\+https?|ftps?|amqps?|ldaps?):\/\/[^/\s:@]+:)([^@/\s]+)@/gi,
    replacement: '$1' + REDACTED + '@',
  },
  // URL 查询参数中的签名/令牌（Azure SAS sig、OAuth access_token 等）
  {
    pattern: /([?&](?:sig|signature|access_token|id_token|api_key)=)([^&\s#]+)/gi,
    replacement: '$1' + REDACTED,
  },
  // 密码/密钥赋值（仅处理非引号值，引号值由上方规则处理）
  {
    pattern: SECRET_ASSIGNMENT,
    replacement: '$1' + REDACTED,
  },
  // 环境变量风格的密钥赋值（如 export GITHUB_TOKEN=xxx，保留变量名，排除已脱敏值）
  {
    pattern:
      /(?<=^|\s)((?:export\s+)?[A-Z][A-Z0-9_]*(?:SECRET|TOKEN|KEY|PASSWORD|PASSWD|CREDENTIAL)[A-Z0-9_]*\s*=\s*)(?!\[REDACTED)\S.*/gm,
    replacement: '$1' + REDACTED,
  },
];

function expandReplacement(replacement: string, args: unknown[]): string {
  if (!replacement.includes('$')) return replacement;
  return replacement.replace(/\$(\d)/g, (_match, index: string) =>
    String(args[Number(index)] ?? ''),
  );
}

export function redactContent(content: string): { cleanContent: string; redactCount: number } {
  let cleanContent = content;
  let redactCount = 0;

  // 单次 replace 同时完成匹配计数与替换，避免每条规则扫描两遍大文件
  for (const { pattern, replacement } of PATTERNS) {
    cleanContent = cleanContent.replace(pattern, (...args: unknown[]) => {
      redactCount++;
      return expandReplacement(replacement, args);
    });
  }

  return { cleanContent, redactCount };
}
