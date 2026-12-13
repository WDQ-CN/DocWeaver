<div align="center">
  <h1>🧶 DocWeaver</h1>
  <p><strong>AI 驱动的代码库文档自动生成与同步 CLI 工具</strong></p>

  ![Version](https://img.shields.io/badge/version-1.0.0-blue)
  ![License](https://img.shields.io/badge/license-GPL%20v3-green)
  ![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen)
  ![TypeScript](https://img.shields.io/badge/typescript-ESM-blue)

  [安装](#安装) | [使用](#使用) | [架构](#架构设计) | [贡献](#参与贡献)
</div>

---

## 项目简介

DocWeaver 是一款面向开发者的 AI-Native 代码库文档自动化工具。只需一条命令，即可将任意代码仓库生成符合 GitHub 高 Star 项目标准的专业 README.md，并通过双重锁死机制自动保持文档与代码同步更新。

**核心价值**：补位 AI 编程工作流，消灭"代码与文档脱节"，实现真正的 Docs-as-Code。

---

<!-- DOCWEAVER_BLOCK_START:features -->
<!-- DOCWEAVER-AUTO-GENERATED: 功能特性 -->
## 功能特性

- **🤖 AI 驱动生成**：基于 LLM 自动分析代码库目录、元数据和代码片段，生成结构化 README
- **🔒 隐私安全防火墙**：自动跳过 `.env*` / `*.env` 变体、`*.pem`、`*.p8`、`credentials.json`、SSH/云厂商凭据等敏感文件（大小写不敏感），正则脱敏 API Key、密码、私钥（含 `aws_secret_access_key` 等带前缀键名）；符号链接仅跟进仓库内部且非敏感目标
- **🔄 增量更新 + 双重锁死**：`update` 通过区块标记 + SHA-1 指纹校验，检测到人工修改时保留整块内容；新内容中缺失的人工修改区块同样保留，区块外的任意手写章节（致谢、路线图、参考资料等）不会被覆盖
- **🧱 区块标记兜底**：生成结果若缺少标记，自动按二级标题切分并补全区块与指纹，保证后续增量更新可用
- **🛡️ 手写文档保护**：README 不含 DocWeaver 标记时默认输出到 `README.docweaver.md`，不覆盖原文件
- **📦 多包管理器支持**：自动识别 Node.js / Go / Rust / Python / Java / PHP / Dart 生态的 npm/yarn/pnpm/bun、go mod、Cargo、pip（含 setup.cfg / setup.py）/poetry/pipenv/uv/pdm、Maven/Gradle、Composer、pub 等配置，并提取项目描述；读取 `.nvmrc` / `.python-version` 版本文件，并从 `LICENSE` 识别 MIT / Apache / GPL 等许可证
- **📊 Token 智能管控**：字符级 Token 预估 + 优先级队列裁剪，超大文件保留截断前缀，不会挤掉后续上下文
- **⚡ 轻量解析**：纯正则解析，无 AST 解析器；递归遵循 `.gitignore` / `.ignore`（含嵌套）与 `.git/info/exclude`，在仓库子目录运行时继承仓库根忽略规则；二进制文件与锁文件自动跳过，超大仓库限制文件读取数与目录树长度
- **🧪 Mock 模式**：设置 `DOCWEAVER_MOCK=true` 即可在无 API Key 下测试全流程
<!-- DOCWEAVER-END -->

---

<!-- DOCWEAVER_BLOCK_START:quick-start -->
<!-- DOCWEAVER-AUTO-GENERATED: 快速开始 -->
## 快速开始

### 前置条件

- **Node.js** >= 20.0.0
- **npm** >= 9.0.0

### 安装

```bash
git clone https://github.com/fewdsasas/DocWeaver.git
cd DocWeaver
npm install
npm run build
```

### 配置 API

```bash
# 通过命令行配置（项目级）
docweaver config --set-key sk-your-api-key --set-model deepseek-chat \
  --set-base-url https://api.deepseek.com/v1

# 用户级全局配置（对所有项目生效）
docweaver config --global --set-key sk-your-api-key

# 或通过环境变量
export DOCWEAVER_API_KEY=sk-your-api-key
export DOCWEAVER_BASE_URL=https://api.deepseek.com/v1
export DOCWEAVER_MODEL=deepseek-chat
export DOCWEAVER_MAX_TOKENS=6000   # 可选：覆盖上下文裁剪预算
export DOCWEAVER_MAX_FILES=2000    # 可选：覆盖扫描读取文件数上限
export DOCWEAVER_MAX_TREE_LINES=5000 # 可选：目录树最大行数
export DOCWEAVER_MAX_RETRIES=3     # 可选：LLM 最大尝试次数（含首次请求）
export DOCWEAVER_TIMEOUT_MS=60000  # 可选：单次 LLM 请求超时
```

> 配置优先级：环境变量 > 项目 `.docweaverrc` > 用户目录 `~/.docweaverrc` > 默认值。
> `.docweaverrc` 在 POSIX 系统上以 `0600` 权限写入（仅当前用户可读写），请勿提交到版本控制。
> `docweaver config` 展示脱敏后的配置，并标注每个值的实际来源（env / project / global）。

### 使用

```bash
# Mock 模式测试（不消耗 API 额度）
DOCWEAVER_MOCK=true node dist/index.js init --dry-run

# 首次生成文档
node dist/index.js init

# 预览模式（不写入文件）
node dist/index.js init --dry-run

# 增量更新（保留人工修改）
node dist/index.js update

# 查看新旧差异
node dist/index.js diff

# CI 中检查文档是否过期（有差异时退出码 1）
node dist/index.js diff --exit-code

# 查看当前配置
node dist/index.js config
```
<!-- DOCWEAVER-END -->

---

<!-- DOCWEAVER_BLOCK_START:tech-stack -->
<!-- DOCWEAVER-AUTO-GENERATED: 技术栈 -->
## 技术栈

| 技术 | 版本 | 说明 |
|------|------|------|
| TypeScript | 6.x | 类型安全，ESM 严格模式 |
| Commander.js | 14.x | CLI 命令框架 |
| OpenAI SDK | 6.x | LLM 调用抽象层 |
| Ora | 9.x | 终端加载动画 |
| ignore | 7.x | .gitignore 规则解析 |
| diff | 9.x | 文本差异计算 |
| fs-extra | 11.x | 增强文件操作 |
| tsup | 8.x | 打包工具 (ESM/CJS/DTS) |
| Jest | 30.x | 单元测试 + 覆盖率 |
<!-- DOCWEAVER-END -->

---

<!-- DOCWEAVER_BLOCK_START:architecture -->
<!-- DOCWEAVER-AUTO-GENERATED: 架构设计 -->
## 架构设计

```
src/
├── cli/              # CLI 命令层
│   ├── init.ts       # init 命令：首次生成
│   ├── update.ts     # update 命令：增量更新
│   ├── diff.ts       # diff 命令：差异对比
│   ├── config.ts     # config 命令：配置管理
│   └── runner.ts     # 上下文加载 + 生成/耗时/Token 统计（命令复用）
├── core/             # 核心引擎
│   ├── pipeline.ts   # 扫描 → 脱敏 → 元数据 → 裁剪 编排
│   ├── scanner.ts    # 目录扫描 + 文件采样 + 目录树构建（.gitignore/.ignore 嵌套继承 + info exclude）
│   ├── parser.ts     # 多包管理器元数据提取
│   ├── generator.ts  # README 生成 + 10 项校验清单
│   ├── merger.ts     # 双重锁死增量更新（标记 + 指纹校验）
│   └── differ.ts     # 文本差异计算
├── llm/              # AI 抽象层
│   ├── client.ts     # OpenAI SDK 封装 + Mock 模式
│   ├── prompt.ts     # System Prompt 构建 (readme-writer)
│   ├── templates.ts  # 6 种项目类型模板
│   └── mock-response.ts # Mock 模式固定响应
├── security/         # 安全防火墙
│   ├── blacklist.ts  # 文件黑名单 (.env* 变体等)
│   └── redactor.ts   # 内容脱敏 (28 种正则模式)
├── types/            # 核心数据契约
│   └── context.ts    # ScanFileItem / ProjectContext
├── utils/            # 工具函数
│   ├── token.ts      # Token 预估 (英文0.55/中文1.5/混合0.8)
│   ├── truncate.ts   # 优先级 Token 裁剪 (P1~P5)
│   ├── output.ts     # 输出文件命名（.docweaver 变体）
│   ├── files.ts      # 锁文件识别（跨模块复用）
│   ├── language.ts   # 从现有 README 识别中/英文
│   ├── markdown.ts   # Markdown 围栏行扫描（生成器/合并器复用）
│   ├── env.ts        # 环境变量正整数解析（复用）
│   └── config.ts     # 配置读写（项目级 + 用户级）
├── config.ts         # 全局常量（扫描/Token/生成/LLM）
└── index.ts          # 入口文件 (commander + dotenv)
```

**核心流程：**

```
扫描目录 ──→ 解析元数据 ──→ 安全脱敏 ──→ Token 管控 ──→ LLM 生成 ──→ 校验输出
    │              │             │              │               │              │
    │  .gitignore  │  pkg.json   │  正则替换    │  >6000 触发   │  System      │  10项检查
    │  黑名单过滤  │  go.mod... │  REDACTED    │  按优先级裁剪  │  Prompt      │  后置修正
    │  折叠截断    │  11种格式  │  28种模式    │               │              │
```
<!-- DOCWEAVER-END -->

---

## 命令参考

| 命令 | 功能 | 参数 |
|------|------|------|
| `init` | 首次生成文档 | `--output <path>` `--dry-run`/`--preview` `--template minimal\|detailed` `--language zh/en` |
| `update` | 增量更新文档 | `--output <path>`（默认 README.md）`--force`（覆盖手写 README）`--preview`/`--dry-run` `--template` `--language`（默认从现有 README 识别） |
| `diff` | 对比差异 | `--source <path>` 或 `--output <path>`（与 update 对称）`--template` `--language` `--exit-code`（有差异时退出码 1） |
| `config` | 配置管理 | `--set-key <key>` `--set-model <model>` `--set-base-url <url>` `--global` |

> `init` 在目标文件已存在时输出为 `<name>.docweaver.md`；`update` 遇到不含 DocWeaver 区块标记的手写文件时同样输出为 `<name>.docweaver.md`，只有显式 `--force` 才会覆盖原文件。生成内容缺少区块标记时会自动按二级标题补全标记与指纹，确保后续 `update` 可增量合并；合并结果与现有内容一致时跳过写盘，并保留原文件的行尾风格（CRLF/LF）。现有 README 不是 UTF-8 编码时 `update` / `diff` 会中止，避免乱码写回。`init` / `update` / `diff` 在未指定 `--language` 时会从现有 README 自动识别输出语言（`init` 仅在目标文件已存在时）；自定义输出文件及其 `.docweaver` 变体会自动从扫描上下文中排除。`diff` 展示的是 `update` 合并后的实际结果。

---

## 开发

```bash
# 安装依赖
npm install

# 类型检查
npm run typecheck

# 代码检查
npm run lint

# 格式检查
npm run format:check

# 运行测试
npm test

# 覆盖率报告（含覆盖率门槛校验）
npm run test:coverage

# 构建
npm run build
```

---

## 参与贡献

欢迎贡献！请遵循以下步骤：

1. Fork 本仓库
2. 创建特性分支 (`git checkout -b feature/amazing-feature`)
3. 提交更改 (`git commit -m 'feat: add amazing feature'`)
4. 推送到分支 (`git push origin feature/amazing-feature`)
5. 提交 Pull Request

---

## 许可证

本项目采用 [GPL-3.0](LICENSE) 许可证。

---

> 🤖 本文档由 DocWeaver 自动生成，内容仅供参考，请以实际代码为准。
> 如发现文档与代码不符，欢迎提交 Issue 或 PR 帮助我们改进。
