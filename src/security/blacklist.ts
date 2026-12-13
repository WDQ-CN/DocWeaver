const SENSITIVE_NAMES = [
  '.envrc',
  '.npmrc',
  '.yarnrc',
  '.pnpmfile.cjs',
  '.netrc',
  '.git-credentials',
  'credentials.json',
  'credentials.yml',
  'credentials.yaml',
  'secrets.json',
  'secrets.toml',
  'serviceAccount.json',
  '.pypirc',
  '.pgpass',
  'id_rsa',
  'id_ed25519',
  'id_ecdsa',
  'id_dsa',
  '.docweaverrc',
  '.vault-token',
  '.htpasswd',
  '.secrets',
  'secret.yml',
  'secret.yaml',
  'secrets.yml',
  'secrets.yaml',
  'docker-compose.override.yml',
];

const SENSITIVE_EXTENSIONS = [
  '.pem',
  '.key',
  '.crt',
  '.cer',
  '.p8',
  '.p12',
  '.pfx',
  '.ppk',
  '.jks',
  '.keystore',
  '.tfstate',
  '.tfvars',
  '.sqlite',
  '.db',
];

const SENSITIVE_PATHS = [
  '.ssh/config',
  '.docker/config.json',
  '.kube/config',
  '.aws/credentials',
  '.cargo/credentials.toml',
  '.config/gcloud/application_default_credentials.json',
  '.config/gh/hosts.yml',
  '.config/hub',
  '.azure/accessTokens.json',
];

// .env 的示例文件允许进入分析，其余 .env* 变体一律视为敏感文件
const ENV_EXAMPLE_ALLOWLIST = new Set(['.env.example', '.env.sample', '.env.template']);

function isEnvVariant(basename: string): boolean {
  if (basename === '.envrc') return true;
  if (/^\.env(?:\.|$)/.test(basename)) return !ENV_EXAMPLE_ALLOWLIST.has(basename);
  // config.env / prod.env 等后缀变体同样可能包含真实密钥
  return basename.endsWith('.env');
}

const BASENAME_BLACKLIST = new Set(SENSITIVE_NAMES);
const EXT_BLACKLIST = new Set(SENSITIVE_EXTENSIONS);
const PATH_BLACKLIST = new Set(SENSITIVE_PATHS.map((entry) => entry.toLowerCase()));

export function isBlacklisted(filePath: string): boolean {
  // 大小写不敏感文件系统（Windows/macOS）上 .ENV 与 .env 指向同一文件
  const normalized = filePath.replace(/\\/g, '/').toLowerCase();
  const basename = normalized.split('/').pop() || '';

  if (isEnvVariant(basename)) return true;

  if (BASENAME_BLACKLIST.has(basename)) return true;

  for (const p of PATH_BLACKLIST) {
    if (normalized === p || normalized.endsWith('/' + p)) return true;
  }

  for (const ext of EXT_BLACKLIST) {
    if (basename.endsWith(ext)) return true;
  }

  // Terraform 备份状态文件（*.tfstate.backup 等）同样包含云资源明文
  if (basename.includes('.tfstate')) return true;

  return false;
}
