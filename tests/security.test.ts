import { isBlacklisted } from '../src/security/blacklist';
import { redactContent } from '../src/security/redactor';

describe('isBlacklisted', () => {
  it('should blacklist .env files', () => {
    expect(isBlacklisted('.env')).toBe(true);
    expect(isBlacklisted('src/.env')).toBe(true);
    expect(isBlacklisted('/project/.env.local')).toBe(true);
    expect(isBlacklisted('.env.production')).toBe(true);
  });

  it('should blacklist .pem files', () => {
    expect(isBlacklisted('key.pem')).toBe(true);
    expect(isBlacklisted('ssl/private.pem')).toBe(true);
  });

  it('should blacklist credentials.json', () => {
    expect(isBlacklisted('credentials.json')).toBe(true);
    expect(isBlacklisted('config/credentials.json')).toBe(true);
  });

  it('should NOT blacklist normal files', () => {
    expect(isBlacklisted('app.ts')).toBe(false);
    expect(isBlacklisted('src/index.ts')).toBe(false);
    expect(isBlacklisted('package.json')).toBe(false);
    expect(isBlacklisted('README.md')).toBe(false);
  });

  it('should blacklist id_rsa', () => {
    expect(isBlacklisted('id_rsa')).toBe(true);
    expect(isBlacklisted('.ssh/id_rsa')).toBe(true);
  });

  it('should blacklist newly added sensitive files', () => {
    expect(isBlacklisted('.env.staging')).toBe(true);
    expect(isBlacklisted('.vault-token')).toBe(true);
    expect(isBlacklisted('secret.yml')).toBe(true);
    expect(isBlacklisted('secret.yaml')).toBe(true);
    expect(isBlacklisted('docker-compose.override.yml')).toBe(true);
  });

  it('should blacklist newly added sensitive extensions', () => {
    expect(isBlacklisted('state.tfstate')).toBe(true);
    expect(isBlacklisted('vars.tfvars')).toBe(true);
    expect(isBlacklisted('data.sqlite')).toBe(true);
    expect(isBlacklisted('app.db')).toBe(true);
    expect(isBlacklisted('cert.pfx')).toBe(true);
  });

  it('should blacklist SSH config path', () => {
    expect(isBlacklisted('project/.ssh/config')).toBe(true);
    expect(isBlacklisted('/home/user/.ssh/config')).toBe(true);
  });

  it('should blacklist SENSITIVE_PATHS at project root level', () => {
    // Bug fix: SENSITIVE_PATHS at root level should also be matched
    expect(isBlacklisted('.ssh/config')).toBe(true);
  });

  it('should blacklist all .env variants beyond fixed names', () => {
    expect(isBlacklisted('.env.test')).toBe(true);
    expect(isBlacklisted('.env.production.local')).toBe(true);
    expect(isBlacklisted('.env.backup')).toBe(true);
    expect(isBlacklisted('config/.env.test')).toBe(true);
    expect(isBlacklisted('.envrc')).toBe(true);
  });

  it('should allow .env example templates', () => {
    expect(isBlacklisted('.env.example')).toBe(false);
    expect(isBlacklisted('.env.sample')).toBe(false);
    expect(isBlacklisted('.env.template')).toBe(false);
    expect(isBlacklisted('config.env.example')).toBe(false);
  });

  it('should blacklist env-suffixed files', () => {
    expect(isBlacklisted('config.env')).toBe(true);
    expect(isBlacklisted('config/prod.env')).toBe(true);
    expect(isBlacklisted('PUSH.ENV')).toBe(true);
  });

  it('should match sensitive names case-insensitively', () => {
    expect(isBlacklisted('.ENV')).toBe(true);
    expect(isBlacklisted('src/.Env.Production')).toBe(true);
    expect(isBlacklisted('CERT.PEM')).toBe(true);
    expect(isBlacklisted('ID_RSA')).toBe(true);
    expect(isBlacklisted('CREDENTIALS.JSON')).toBe(true);
    expect(isBlacklisted('Project/.SSH/config')).toBe(true);
  });

  it('should blacklist common credential files and stores', () => {
    expect(isBlacklisted('.netrc')).toBe(true);
    expect(isBlacklisted('.git-credentials')).toBe(true);
    expect(isBlacklisted('.pypirc')).toBe(true);
    expect(isBlacklisted('.pgpass')).toBe(true);
    expect(isBlacklisted('push.ppk')).toBe(true);
    expect(isBlacklisted('app.jks')).toBe(true);
    expect(isBlacklisted('store.keystore')).toBe(true);
    expect(isBlacklisted('project/.docker/config.json')).toBe(true);
    expect(isBlacklisted('project/.kube/config')).toBe(true);
    expect(isBlacklisted('project/.aws/credentials')).toBe(true);
    expect(isBlacklisted('project/.cargo/credentials.toml')).toBe(true);
    expect(isBlacklisted('project/.config/gcloud/application_default_credentials.json')).toBe(true);
  });

  it('should blacklist additional SSH keys, secrets files and CLI credential stores', () => {
    expect(isBlacklisted('id_ecdsa')).toBe(true);
    expect(isBlacklisted('.ssh/id_dsa')).toBe(true);
    expect(isBlacklisted('secrets.yml')).toBe(true);
    expect(isBlacklisted('.secrets')).toBe(true);
    expect(isBlacklisted('AuthKey_ABC123.p8')).toBe(true);
    expect(isBlacklisted('project/.config/gh/hosts.yml')).toBe(true);
    expect(isBlacklisted('project/.config/hub')).toBe(true);
    expect(isBlacklisted('project/.azure/accessTokens.json')).toBe(true);
  });

  it('should blacklist YAML credentials and Terraform state backups', () => {
    expect(isBlacklisted('config/credentials.yml')).toBe(true);
    expect(isBlacklisted('credentials.yaml')).toBe(true);
    expect(isBlacklisted('secrets.toml')).toBe(true);
    expect(isBlacklisted('terraform.tfstate.backup')).toBe(true);
    expect(isBlacklisted('prod.tfstate.d')).toBe(true);
  });
});

describe('redactContent', () => {
  it('should redact password assignments and report count', () => {
    const { cleanContent, redactCount } = redactContent('password=123');
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(redactCount).toBe(1);
  });

  it('should redact quoted JSON secret assignments while preserving keys', () => {
    const { cleanContent, redactCount } = redactContent(
      '{"password": "hunter2", "apiKey": "abc123456"}',
    );

    expect(cleanContent).toContain('"password"');
    expect(cleanContent).toContain('"apiKey"');
    expect(cleanContent).not.toContain('hunter2');
    expect(cleanContent).not.toContain('abc123456');
    expect(redactCount).toBe(2);
  });

  it('should preserve quotes for TOML/YAML quoted values', () => {
    const { cleanContent, redactCount } = redactContent('password = "hunter2"');

    expect(cleanContent).toContain('"');
    expect(cleanContent).not.toContain('hunter2');
    expect(redactCount).toBe(1);
  });

  it('should redact XML secret elements while preserving tags', () => {
    const { cleanContent, redactCount } = redactContent(
      '<settings><password>hunter2</password><token>abc123</token></settings>',
    );

    expect(cleanContent).toContain('<password>');
    expect(cleanContent).toContain('<token>');
    expect(cleanContent).not.toContain('hunter2');
    expect(cleanContent).not.toContain('abc123');
    expect(redactCount).toBe(2);
  });

  it('should redact quoted keys with unquoted YAML values', () => {
    const { cleanContent, redactCount } = redactContent("'password': hunter2");

    expect(cleanContent).toContain("'password'");
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(cleanContent).not.toContain('hunter2');
    expect(redactCount).toBe(1);
  });

  it('should redact prefixed secret keys', () => {
    const { cleanContent, redactCount } = redactContent(
      'aws_secret_access_key: wJalrXUtnFEMI\n\ndb_password: hunter2\n\n{"aws_secret_access_key": "abc123"}',
    );

    expect(cleanContent).toContain('aws_secret_access_key');
    expect(cleanContent).toContain('db_password');
    expect(cleanContent).not.toContain('wJalrXUtnFEMI');
    expect(cleanContent).not.toContain('hunter2');
    expect(cleanContent).not.toContain('abc123');
    expect(redactCount).toBe(3);
  });

  it('should redact AWS keys', () => {
    const { cleanContent, redactCount } = redactContent('AKIAIOSFODNN7EXAMPLE');
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(redactCount).toBe(1);
  });

  it('should not modify clean content', () => {
    const { cleanContent, redactCount } = redactContent('const name = "hello world";');
    expect(cleanContent).toBe('const name = "hello world";');
    expect(redactCount).toBe(0);
  });

  it('should not treat dash-prefixed words containing "sk-" as secrets', () => {
    const content = 'risk-assessment-framework-standards and task-management-improvements';
    const { cleanContent, redactCount } = redactContent(content);

    expect(cleanContent).toBe(content);
    expect(redactCount).toBe(0);
  });

  it('should not redact TypeScript type annotations', () => {
    const content = [
      'interface Config {',
      '  token: string;',
      '  password: number;',
      '  secret: string | null;',
      '  apiKey: Promise<string>;',
      '}',
    ].join('\n');
    const { cleanContent, redactCount } = redactContent(content);

    expect(cleanContent).toBe(content);
    expect(redactCount).toBe(0);
  });

  it('should not redact Python type annotations', () => {
    const content = [
      'class Config:',
      '    token: str',
      '    password: int',
      '    api_key: Optional[str]',
      '    secret: bytes',
    ].join('\n');
    const { cleanContent, redactCount } = redactContent(content);

    expect(cleanContent).toBe(content);
    expect(redactCount).toBe(0);
  });

  it('should not redact equality comparisons', () => {
    const content = "if (password == 'secret') {\n  login();\n}";
    const { cleanContent, redactCount } = redactContent(content);

    expect(cleanContent).toBe(content);
    expect(redactCount).toBe(0);
  });

  it('should redact private key headers', () => {
    const { cleanContent, redactCount } = redactContent('-----BEGIN RSA PRIVATE KEY-----');
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(redactCount).toBe(1);
  });

  it('should handle many private key headers without pathological backtracking', () => {
    const start = Date.now();
    const { cleanContent } = redactContent('-----BEGIN RSA PRIVATE KEY-----\n'.repeat(5000));

    expect(cleanContent).not.toContain('-----BEGIN RSA PRIVATE KEY-----');
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('should redact Bearer tokens', () => {
    const { cleanContent, redactCount } = redactContent(
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    );
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(redactCount).toBe(1);
  });

  it('should redact GitHub tokens', () => {
    const { cleanContent, redactCount } = redactContent(
      'token: ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefgh',
    );
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(redactCount).toBe(1);
  });

  it('should redact Slack tokens', () => {
    const { cleanContent, redactCount } = redactContent('SLACK_TOKEN=xoxb-12345-67890-abcde');
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(redactCount).toBe(1);
  });

  it('should redact Stripe keys', () => {
    for (const token of [
      'sk_live_abcdefghijklmnopqrstuv',
      'pk_test_abcdefghijklmnopqrstuv',
      'rk_live_abcdefghijklmnopqrstuv',
    ]) {
      const { cleanContent, redactCount } = redactContent(token);
      expect(cleanContent).toContain('[REDACTED_SECRET]');
      expect(redactCount).toBe(1);
    }
  });

  it('should redact OpenAI project and Anthropic keys', () => {
    for (const token of ['sk-proj-' + 'a'.repeat(24), 'sk-ant-api03-' + 'b'.repeat(24)]) {
      const { cleanContent, redactCount } = redactContent(token);
      expect(cleanContent).not.toContain(token);
      expect(redactCount).toBe(1);
    }
  });

  it('should redact database connection strings', () => {
    const { cleanContent, redactCount } = redactContent(
      'DATABASE_URL=postgres://admin:s3cret@db.example.com:5432/mydb',
    );
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(cleanContent).not.toContain('s3cret');
    expect(redactCount).toBe(1);
  });

  it('should redact database URLs with URL-encoded characters in password', () => {
    const { cleanContent, redactCount } = redactContent(
      'mongodb://user:p%40ssword@host.example.com/db',
    );
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(cleanContent).not.toContain('p%40ssword');
    expect(redactCount).toBe(1);
  });

  it('should redact credentials in http and git URLs', () => {
    const cases: Array<[string, string]> = [
      ['https://deploy:secret-token@example.com/repo.git', 'secret-token'],
      [
        'git+https://user:ghp_abcdefghijklmnopqrstuv@github.com/org/repo.git',
        'ghp_abcdefghijklmnopqrstuv',
      ],
    ];

    for (const [url, secret] of cases) {
      const { cleanContent } = redactContent(url);
      expect(cleanContent).toContain('[REDACTED_SECRET]@');
      expect(cleanContent).not.toContain(secret);
    }
  });

  it('should handle long percent-heavy strings without exponential backtracking', () => {
    const start = Date.now();
    const { redactCount } = redactContent('%'.repeat(20000));

    expect(redactCount).toBe(0);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('should redact bare JWT tokens without Bearer prefix', () => {
    const { cleanContent, redactCount } = redactContent(
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    );
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(redactCount).toBe(1);
  });

  it('should redact secret/token/apikey keyword assignments', () => {
    const { cleanContent: c1 } = redactContent('api_key=sk-abc123def456');
    expect(c1).toContain('[REDACTED_SECRET]');
    const { cleanContent: c2 } = redactContent('secret: my_secret_value');
    expect(c2).toContain('[REDACTED_SECRET]');
    const { cleanContent: c3 } = redactContent('access_key = AK_123456789');
    expect(c3).toContain('[REDACTED_SECRET]');
  });

  it('should redact GitLab tokens', () => {
    const { cleanContent, redactCount } = redactContent('GITLAB_TOKEN=glpat-ABCDEFGHijklmnopqrst');
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(redactCount).toBe(1);
  });

  it('should redact multi-word password values', () => {
    const { cleanContent } = redactContent('password = my secret pass word');
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(cleanContent).not.toContain('my secret pass word');
  });

  it('should redact env var style secrets (GITHUB_TOKEN)', () => {
    const { cleanContent } = redactContent(
      'export GITHUB_TOKEN=ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefgh',
    );
    // GitHub token pattern + env var pattern 可能各匹配一次，但值至少被脱敏
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(cleanContent).not.toContain('ghp_ABCDEF');
  });

  it('should redact env var style AWS secret key', () => {
    const { cleanContent } = redactContent(
      'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    );
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(cleanContent).not.toContain('wJalrXUtnFEMI');
  });

  it('should redact npm, PyPI, Google OAuth and SendGrid tokens', () => {
    const tokens = [
      'npm_' + 'a'.repeat(36),
      'pypi-' + 'A'.repeat(60),
      'GOCSPX-' + 'b'.repeat(24),
      'SG.' + 'a'.repeat(22) + '.' + 'b'.repeat(22),
    ];

    for (const token of tokens) {
      const { cleanContent, redactCount } = redactContent(token);
      expect(cleanContent).not.toContain(token);
      expect(redactCount).toBe(1);
    }
  });

  it('should redact HuggingFace, Shopify, DigitalOcean and Telegram tokens', () => {
    const tokens = [
      'hf_' + 'a'.repeat(34),
      'shpat_' + 'a'.repeat(32),
      'dop_v1_' + 'b'.repeat(64),
      '123456789:' + 'C'.repeat(35),
    ];

    for (const token of tokens) {
      const { cleanContent, redactCount } = redactContent(token);
      expect(cleanContent).not.toContain(token);
      expect(redactCount).toBe(1);
    }
  });

  it('should redact Azure AccountKey assignments', () => {
    const { cleanContent, redactCount } = redactContent('AccountKey=abc123DEF456ghi789==');

    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(cleanContent).not.toContain('abc123DEF456ghi789');
    expect(redactCount).toBe(1);
  });

  it('should not double-redact already redacted env vars', () => {
    // 第一次脱敏后不应产生额外的 redactCount
    const { cleanContent, redactCount } = redactContent('SLACK_TOKEN=xoxb-12345-67890-abcde');
    // Slack token 模式匹配 1 次，env var 模式因负向前瞻不匹配
    expect(cleanContent).toContain('[REDACTED_SECRET]');
    expect(redactCount).toBe(1);
  });

  it('should handle long underscore-heavy lines without pathological backtracking', () => {
    const content = 'a_'.repeat(20000) + ' = value';
    const start = Date.now();
    redactContent(content);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('should preserve environment variable names when redacting', () => {
    const { cleanContent } = redactContent(
      'export DB_PASSWORD=hunter2\nSTRIPE_SECRET_KEY=sk_live_abcdefghijklmnop',
    );

    expect(cleanContent).toContain('DB_PASSWORD=');
    expect(cleanContent).toContain('STRIPE_SECRET_KEY=');
    expect(cleanContent).not.toContain('hunter2');
    expect(cleanContent).not.toContain('sk_live_abcdefghijklmnop');
  });

  it('should redact camelCase secret keys in JSON', () => {
    const { cleanContent, redactCount } = redactContent(
      '{"privateKey": "rrr111", "accessKey": "aaa222", "clientSecret": "ccc333"}',
    );

    expect(cleanContent).toContain('"privateKey"');
    expect(cleanContent).toContain('"accessKey"');
    expect(cleanContent).toContain('"clientSecret"');
    expect(cleanContent).not.toContain('rrr111');
    expect(cleanContent).not.toContain('aaa222');
    expect(cleanContent).not.toContain('ccc333');
    expect(redactCount).toBe(3);
  });

  it('should redact credentials in non-HTTP URLs', () => {
    const urls = [
      'amqp://guest:supersecure@rabbit:5672',
      'ftp://user:ftppass@files.example.com',
      'ldaps://admin:ldappass@directory.example.com',
    ];
    const cleaned = urls.map((url) => redactContent(url).cleanContent).join('\n');

    expect(cleaned.match(/\[REDACTED_SECRET\]@/g)).toHaveLength(3);
    expect(cleaned).not.toContain('supersecure');
    expect(cleaned).not.toContain('ftppass');
    expect(cleaned).not.toContain('ldappass');
  });

  it('should redact signature query parameters', () => {
    const content =
      'https://example.blob.core.windows.net/file?sv=2024-01-01&sig=abc123SECRET&rest=keep';
    const { cleanContent, redactCount } = redactContent(content);

    expect(cleanContent).toContain('sig=[REDACTED_SECRET]');
    expect(cleanContent).toContain('rest=keep');
    expect(cleanContent).not.toContain('abc123SECRET');
    expect(redactCount).toBe(1);

    const safe = 'https://example.com/search?foo=bar&page=2';
    expect(redactContent(safe).cleanContent).toBe(safe);
  });
});
