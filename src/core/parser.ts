import { ScanFileItem, ProjectMetadata } from '../types/context';

// 依赖列表仅用于提示 LLM，限制条数避免元数据挤占 Token 预算
const MAX_LISTED_DEPS = 30;

function limitDeps(deps: string[] | undefined): string[] | undefined {
  return deps ? deps.slice(0, MAX_LISTED_DEPS) : undefined;
}

function dependencyKeys(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.keys(value);
}

function uniqueDeps(...lists: string[][]): string[] {
  return limitDeps([...new Set(lists.flat())]) ?? [];
}

function stripVersionSpec(spec: string): string {
  return spec.split(/[=<>~!;\[\]\s]/)[0].trim();
}

function tomlSection(content: string, name: string): string | null {
  const normalized = content.replace(/\r\n?/g, '\n');
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^\\[${escaped}\\]\\n([\\s\\S]*?)(?=\\n\\[|(?![\\s\\S]))`, 'm');
  return normalized.match(pattern)?.[1] ?? null;
}

function parseCargoDependencies(content: string): {
  dependencies: string[];
  devDependencies: string[];
} {
  const dependencies = new Set<string>();
  const devDependencies = new Set<string>();
  let section = '';

  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const sectionMatch = line.match(/^\[(.+?)\]$/);
    if (sectionMatch) {
      section = sectionMatch[1].trim().toLowerCase();
      continue;
    }

    // 支持 `serde.workspace = true` 这类 workspace 继承写法
    const depMatch = line.match(/^([A-Za-z0-9_-]+)(?:\s*\.\s*[A-Za-z0-9_-]+)*\s*=/);
    if (!depMatch) continue;
    // 支持 target.'cfg(...)'.dependencies 与 [workspace.dependencies] 等分段名
    if (section.endsWith('dev-dependencies')) {
      devDependencies.add(depMatch[1]);
    } else if (
      section === 'dependencies' ||
      section === 'build-dependencies' ||
      section.endsWith('.dependencies')
    ) {
      dependencies.add(depMatch[1]);
    }
  }

  return { dependencies: [...dependencies], devDependencies: [...devDependencies] };
}

function parseGradleDependencies(content: string): {
  dependencies: string[];
  devDependencies: string[];
} {
  const dependencies = new Set<string>();
  const devDependencies = new Set<string>();
  const source = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const pattern =
    /\b(implementation|api|compileOnly|runtimeOnly|testImplementation|testRuntimeOnly|androidTestImplementation)\s*\(?\s*["']([^"']+)["']/g;

  for (const match of source.matchAll(pattern)) {
    const artifact = match[2].split(':')[1];
    if (!artifact) continue;
    const name = artifact.trim();
    (match[1].startsWith('test') || match[1].startsWith('androidTest')
      ? devDependencies
      : dependencies
    ).add(name);
  }

  return { dependencies: [...dependencies], devDependencies: [...devDependencies] };
}

function parseMavenDependencies(content: string): {
  dependencies: string[];
  devDependencies: string[];
} {
  const dependencies = new Set<string>();
  const devDependencies = new Set<string>();

  for (const block of content.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
    const artifact = block[1].match(/<artifactId>\s*([^<]+?)\s*<\/artifactId>/);
    if (!artifact || artifact[1].includes('$')) continue;
    const name = artifact[1].trim();
    const scope = block[1].match(/<scope>\s*([^<]+?)\s*<\/scope>/)?.[1]?.toLowerCase();
    (scope === 'test' ? devDependencies : dependencies).add(name);
  }

  return { dependencies: [...dependencies], devDependencies: [...devDependencies] };
}

interface ComposerMetadata {
  name?: string;
  version?: string;
  description?: string;
  license?: string;
  phpVersion?: string;
  dependencies: string[];
  devDependencies: string[];
}

function parseComposer(content: string): ComposerMetadata | null {
  try {
    const p = JSON.parse(content);
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    const filter = (value: unknown): string[] =>
      dependencyKeys(value).filter((name) => name !== 'php' && !name.startsWith('ext-'));

    const license =
      typeof p.license === 'string'
        ? p.license
        : Array.isArray(p.license) && typeof p.license[0] === 'string'
          ? p.license[0]
          : undefined;
    const phpConstraint = p.require && typeof p.require.php === 'string' ? p.require.php : '';
    const phpVersion = phpConstraint.match(/(\d+\.\d+)/)?.[1];

    return {
      name: typeof p.name === 'string' ? p.name : undefined,
      version: typeof p.version === 'string' ? p.version : undefined,
      description: typeof p.description === 'string' ? p.description : undefined,
      license,
      phpVersion,
      dependencies: filter(p.require),
      devDependencies: filter(p['require-dev']),
    };
  } catch {
    return null;
  }
}

function parsePubspec(content: string): {
  name?: string;
  version?: string;
  description?: string;
  dartVersion?: string;
  dependencies: string[];
  devDependencies: string[];
} {
  const dependencies = new Set<string>();
  const devDependencies = new Set<string>();
  let name: string | undefined;
  let version: string | undefined;
  let description: string | undefined;
  let dartVersion: string | undefined;
  let section = '';

  for (const rawLine of content.split('\n')) {
    const line = rawLine.replace(/\t/g, '  ');
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const indent = line.length - line.trimStart().length;
    const keyMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (!keyMatch) continue;

    const key = keyMatch[1];
    const value = keyMatch[2]
      .replace(/\s+#.*$/, '')
      .replace(/^['"]|['"]$/g, '')
      .trim();

    if (indent === 0) {
      if (key === 'dependencies') {
        section = 'dependencies';
      } else if (key === 'dev_dependencies') {
        section = 'dev_dependencies';
      } else if (key === 'environment') {
        section = 'environment';
      } else {
        section = '';
        if (key === 'name' && value) name = value;
        if (key === 'version' && value) version = value;
        if (key === 'description' && value) description = value;
      }
      continue;
    }

    if (indent === 2) {
      if (section === 'environment' && key === 'sdk') {
        dartVersion = dartVersion || value.match(/(\d+\.\d+)/)?.[1];
      } else if (
        (section === 'dependencies' || section === 'dev_dependencies') &&
        key !== 'sdk' &&
        key !== 'flutter' &&
        key !== 'flutter_test'
      ) {
        (section === 'dependencies' ? dependencies : devDependencies).add(key);
      }
    }
  }

  return {
    name,
    version,
    description,
    dartVersion,
    dependencies: [...dependencies],
    devDependencies: [...devDependencies],
  };
}

function parsePipfile(content: string): { dependencies: string[]; devDependencies: string[] } {
  const dependencies = new Set<string>();
  const devDependencies = new Set<string>();
  let section = '';

  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const sectionMatch = line.match(/^\[(.+?)\]$/);
    if (sectionMatch) {
      section = sectionMatch[1].trim().toLowerCase();
      continue;
    }
    if (section !== 'packages' && section !== 'dev-packages') continue;

    const depMatch = line.match(/^["']?([A-Za-z0-9_.-]+)["']?\s*=/);
    if (!depMatch) continue;
    (section === 'packages' ? dependencies : devDependencies).add(depMatch[1]);
  }

  return { dependencies: [...dependencies], devDependencies: [...devDependencies] };
}

function parseOptionalDependencies(content: string): string[] {
  const start = content.search(/^\[project\.optional-dependencies\]\s*$/m);
  if (start === -1) return [];

  const names = new Set<string>();
  for (const line of content.slice(start).split('\n').slice(1)) {
    if (/^\s*\[/.test(line)) break;
    for (const match of line.matchAll(/["']([^"']+)["']/g)) {
      const name = stripVersionSpec(match[1]);
      if (name) names.add(name);
    }
  }
  return [...names];
}

function parsePoetryDevDependencies(content: string): string[] {
  const names = new Set<string>();
  let inGroup = false;

  for (const line of content.split('\n')) {
    if (/^\s*\[/.test(line)) {
      inGroup =
        /^\[tool\.poetry\.(?:dev-dependencies|group\.[A-Za-z0-9_-]+\.dependencies)\]\s*$/.test(
          line,
        );
      continue;
    }
    if (!inGroup) continue;
    const dep = line.match(/^([A-Za-z0-9_.-]+)\s*=/);
    if (dep && dep[1].toLowerCase() !== 'python') names.add(dep[1]);
  }
  return [...names];
}

function parsePythonDependencies(content: string): string[] {
  const names: string[] = [];

  const start = content.search(/^dependencies\s*=\s*\[/m);
  if (start !== -1) {
    const rest = content.slice(start);
    const end = rest.search(/^\]\s*$/m);
    if (end !== -1) {
      const body = rest.slice(rest.indexOf('[') + 1, end);
      for (const match of body.matchAll(/["']([^"']+)["']/g)) {
        names.push(match[1]);
      }
    } else {
      // 单行内联数组：dependencies = ["requests>=2"]
      const lineEnd = rest.indexOf('\n');
      const line = rest.slice(rest.indexOf('[') + 1, lineEnd === -1 ? undefined : lineEnd);
      const close = line.lastIndexOf(']');
      for (const match of line
        .slice(0, close === -1 ? undefined : close)
        .matchAll(/["']([^"']+)["']/g)) {
        names.push(match[1]);
      }
    }
  }

  const poetryStart = content.search(/^\[tool\.poetry\.dependencies\]\s*$/m);
  if (poetryStart !== -1) {
    const lines = content.slice(poetryStart).split('\n').slice(1);
    for (const line of lines) {
      if (/^\s*\[/.test(line)) break;
      const depMatch = line.match(/^([A-Za-z0-9_.-]+)\s*=/);
      if (depMatch && depMatch[1].toLowerCase() !== 'python') {
        names.push(depMatch[1]);
      }
    }
  }

  return [...new Set(names.map(stripVersionSpec).filter(Boolean))];
}

function parseRequirements(content: string): string[] {
  return [
    ...new Set(
      content
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#') && !line.startsWith('-'))
        .map(stripVersionSpec)
        .filter(Boolean),
    ),
  ];
}

function parseSetupCfg(content: string): {
  name?: string;
  version?: string;
  description?: string;
  license?: string;
  pythonVersion?: string;
  dependencies: string[];
  devDependencies: string[];
} {
  const sections = new Map<string, Map<string, string[]>>();
  let section = '';
  let multiKey: string | null = null;

  const push = (sec: string, key: string, value: string): void => {
    if (!sections.has(sec)) sections.set(sec, new Map());
    const map = sections.get(sec)!;
    if (!map.has(key)) map.set(key, []);
    if (value) map.get(key)!.push(value);
  };

  for (const rawLine of content.split(/\r\n?|\n/)) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line.trim() || /^\s*[#;]/.test(line)) continue;

    const sec = line.match(/^\[([^\]]+)\]$/);
    if (sec) {
      section = sec[1].trim().toLowerCase();
      multiKey = null;
      continue;
    }
    if (/^\s/.test(line)) {
      if (multiKey) push(section, multiKey, line.trim());
      continue;
    }

    const kv = line.match(/^([^=]+?)\s*=\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1].trim().toLowerCase();
    const value = kv[2].trim();
    push(section, key, value);
    multiKey = value ? null : key;
  }

  const valueOf = (sec: string, key: string): string | undefined => {
    const values = sections.get(sec)?.get(key);
    return values?.find((value) => Boolean(value));
  };
  const listOf = (sec: string, key: string): string[] =>
    (sections.get(sec)?.get(key) ?? []).filter((value) => value && !value.startsWith('#'));

  const dependencies = listOf('options', 'install_requires').map(stripVersionSpec).filter(Boolean);
  const devDependencies = new Set<string>(
    listOf('options', 'tests_require').map(stripVersionSpec).filter(Boolean),
  );
  const extras = sections.get('options.extras_require');
  if (extras) {
    for (const values of extras.values()) {
      for (const value of values) {
        const name = stripVersionSpec(value);
        if (name && !name.startsWith('#')) devDependencies.add(name);
      }
    }
  }

  return {
    name: valueOf('metadata', 'name'),
    version: valueOf('metadata', 'version'),
    description: valueOf('metadata', 'description'),
    license: valueOf('metadata', 'license'),
    pythonVersion: valueOf('options', 'python_requires')?.match(/(\d+\.\d+)/)?.[1],
    dependencies,
    devDependencies: [...devDependencies],
  };
}

function parseSetupPy(content: string): {
  name?: string;
  version?: string;
  description?: string;
  license?: string;
  pythonVersion?: string;
  dependencies: string[];
} {
  const pick = (key: string): string | undefined =>
    content.match(new RegExp(`\\b${key}\\s*=\\s*['"]([^'"]+)['"]`))?.[1];
  const list = (key: string): string[] => {
    const match = content.match(new RegExp(`\\b${key}\\s*=\\s*\\[([\\s\\S]*?)\\]`));
    if (!match) return [];
    return [...match[1].matchAll(/["']([^"']+)["']/g)]
      .map((item) => stripVersionSpec(item[1]))
      .filter(Boolean);
  };

  return {
    name: pick('name'),
    version: pick('version'),
    description: pick('description'),
    license: pick('license'),
    pythonVersion: pick('python_requires')?.match(/(\d+\.\d+)/)?.[1],
    dependencies: list('install_requires'),
  };
}

function parseScripts(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const scripts: Record<string, string> = {};
  let count = 0;
  for (const [name, command] of Object.entries(value)) {
    if (typeof command !== 'string') continue;
    scripts[name] = command;
    count++;
    if (count >= MAX_LISTED_DEPS) break;
  }
  return scripts;
}

function buildFileIndex(files: ScanFileItem[]): Map<string, ScanFileItem> {
  const index = new Map<string, ScanFileItem>();
  for (const file of files) {
    const normalized = file.path.replace(/\\/g, '/');
    const basename = (normalized.split('/').pop() || normalized).toLowerCase();
    const existing = index.get(basename);
    // 同名文件优先取层级最浅的（通常是项目根目录的配置）
    if (!existing || file.path.length < existing.path.length) {
      index.set(basename, file);
    }
  }
  return index;
}

function detectLicenseFromFile(files: ScanFileItem[]): string | undefined {
  const candidates = files.filter((file) => {
    const basename = file.path.replace(/\\/g, '/').split('/').pop() || '';
    return /^(?:licen[cs]e|copying)(?:[-_][a-z0-9]+)*(?:\.(?:md|markdown|txt))?$/i.test(basename);
  });

  for (const file of candidates) {
    const text = file.content.slice(0, 3000);
    if (/MIT License|Permission is hereby granted, free of charge/i.test(text)) return 'MIT';
    if (/Apache License,?\s+Version 2\.0/i.test(text)) return 'Apache-2.0';
    if (/GNU GENERAL PUBLIC LICENSE\s+Version 3/i.test(text)) return 'GPL-3.0';
    if (/GNU GENERAL PUBLIC LICENSE\s+Version 2/i.test(text)) return 'GPL-2.0';
    if (/Mozilla Public License\s+Version 2\.0/i.test(text)) return 'MPL-2.0';
    if (/BSD 3-Clause|Redistribution and use in source and binary forms/i.test(text)) {
      return 'BSD-3-Clause';
    }
    if (/ISC License/i.test(text)) return 'ISC';
    if (/This is free and unencumbered software released into the public domain/i.test(text)) {
      return 'Unlicense';
    }
  }
  return undefined;
}

export function parseAllMetadata(files: ScanFileItem[]): ProjectMetadata {
  const metadata: ProjectMetadata = {};
  const filesByName = buildFileIndex(files);

  // Node.js - package.json
  const pkgJson = filesByName.get('package.json');
  if (pkgJson) {
    try {
      const p = JSON.parse(pkgJson.content);
      if (!p || typeof p !== 'object' || Array.isArray(p)) {
        throw new Error('package.json must be a JSON object');
      }
      metadata.name = typeof p.name === 'string' ? p.name : undefined;
      metadata.version = typeof p.version === 'string' ? p.version : undefined;
      metadata.description = typeof p.description === 'string' ? p.description : undefined;
      const rawLicense =
        typeof p.license === 'string'
          ? p.license
          : p.license && typeof p.license === 'object' && typeof p.license.type === 'string'
            ? p.license.type
            : undefined;
      // "SEE LICENSE IN <file>" 不是许可证名称，交给 LICENSE 文件识别
      metadata.license =
        rawLicense && !/^SEE LICENSE IN\b/i.test(rawLicense) ? rawLicense : undefined;
      metadata.nodeVersion =
        p.engines && typeof p.engines.node === 'string'
          ? p.engines.node
          : p.volta && typeof p.volta.node === 'string'
            ? p.volta.node
            : undefined;
      metadata.scripts = parseScripts(p.scripts);
      metadata.dependencies = uniqueDeps(
        dependencyKeys(p.dependencies),
        dependencyKeys(p.peerDependencies),
        dependencyKeys(p.optionalDependencies),
      );
      metadata.devDependencies = limitDeps(dependencyKeys(p.devDependencies));
      metadata.packageManager = 'npm';
      if (typeof p.packageManager === 'string') {
        const manager = p.packageManager.split('@')[0].toLowerCase();
        if (manager === 'npm' || manager === 'yarn' || manager === 'pnpm' || manager === 'bun') {
          metadata.packageManager = manager;
        }
      }
    } catch {
      console.warn(`⚠️ 无法解析 ${pkgJson.path}，已跳过`);
    }
  }

  // 版本文件兜底（很多仓库只提交 .nvmrc / .tool-versions，而不写 engines）
  if (!metadata.nodeVersion) {
    const versionFile = filesByName.get('.nvmrc') ?? filesByName.get('.node-version');
    const version =
      versionFile?.content.trim().split(/\s+/)[0]?.replace(/^v/, '') ??
      filesByName
        .get('.tool-versions')
        ?.content.match(/^node(?:js)?\s+v?(\d+(?:\.\d+){0,2})/m)?.[1];
    if (version && /^\d+(?:\.\d+){0,2}$/.test(version)) {
      metadata.nodeVersion = version;
    }
  }

  // 锁文件优先于 package.json 的 npm 默认值；非 Node 生态项目不受影响
  if (!metadata.packageManager || metadata.packageManager === 'npm') {
    if (filesByName.has('pnpm-lock.yaml')) {
      metadata.packageManager = 'pnpm';
    } else if (filesByName.has('yarn.lock')) {
      metadata.packageManager = 'yarn';
    } else if (filesByName.has('bun.lock') || filesByName.has('bun.lockb')) {
      metadata.packageManager = 'bun';
    } else if (!metadata.packageManager && filesByName.has('package-lock.json')) {
      metadata.packageManager = 'npm';
    }
  }

  // PHP - composer.json
  const composerJson = filesByName.get('composer.json');
  if (composerJson) {
    const composer = parseComposer(composerJson.content);
    if (composer) {
      metadata.name = metadata.name || composer.name;
      metadata.version = metadata.version || composer.version;
      metadata.description = metadata.description || composer.description;
      metadata.license = metadata.license || composer.license;
      metadata.phpVersion = metadata.phpVersion || composer.phpVersion;
      metadata.packageManager = metadata.packageManager || 'composer';
      if (!metadata.dependencies?.length && composer.dependencies.length) {
        metadata.dependencies = limitDeps(composer.dependencies);
      }
      if (!metadata.devDependencies?.length && composer.devDependencies.length) {
        metadata.devDependencies = limitDeps(composer.devDependencies);
      }
    }
  }

  // Dart/Flutter - pubspec.yaml
  const pubspec = filesByName.get('pubspec.yaml');
  if (pubspec) {
    const parsed = parsePubspec(pubspec.content);
    metadata.name = metadata.name || parsed.name;
    metadata.version = metadata.version || parsed.version;
    metadata.description = metadata.description || parsed.description;
    metadata.dartVersion = metadata.dartVersion || parsed.dartVersion;
    metadata.packageManager = metadata.packageManager || 'pub';
    if (!metadata.dependencies?.length && parsed.dependencies.length) {
      metadata.dependencies = limitDeps(parsed.dependencies);
    }
    if (!metadata.devDependencies?.length && parsed.devDependencies.length) {
      metadata.devDependencies = limitDeps(parsed.devDependencies);
    }
  }

  // Go - go.mod
  const goMod = filesByName.get('go.mod');
  if (goMod) {
    const m = goMod.content.match(/^module\s+(\S+)/m);
    const v = goMod.content.match(/^go\s+(\S+)/m) ?? goMod.content.match(/^toolchain\s+go(\S+)/m);
    if (m) {
      metadata.name = metadata.name || m[1];
    }
    metadata.packageManager = metadata.packageManager || 'go';
    if (v) metadata.goVersion = v[1];
    const deps = goMod.content.match(/^\s+(\S+)\s+v[\d.]+/gm);
    if (deps && !metadata.dependencies) {
      metadata.dependencies = limitDeps(deps.map((d) => d.trim().split(/\s+/)[0]));
    }
  }

  // Rust - Cargo.toml
  const cargoToml = filesByName.get('cargo.toml');
  if (cargoToml) {
    const packageSection = tomlSection(cargoToml.content, 'package') ?? '';
    const workspacePackageSection = tomlSection(cargoToml.content, 'workspace.package') ?? '';
    const coordinateSource = packageSection || workspacePackageSection;

    const n = coordinateSource.match(/^name\s*=\s*"([^"]+)"/m);
    const ver =
      coordinateSource.match(/^version\s*=\s*"([^"]+)"/m) ??
      workspacePackageSection.match(/^version\s*=\s*"([^"]+)"/m);
    const desc = coordinateSource.match(/^description\s*=\s*"([^"]+)"/m);
    const lic = coordinateSource.match(/^license\s*=\s*"([^"]+)"/m);
    if (n) {
      metadata.name = metadata.name || n[1];
    }
    metadata.packageManager = metadata.packageManager || 'cargo';
    if (ver) metadata.version = metadata.version || ver[1];
    if (desc) metadata.description = metadata.description || desc[1];
    if (lic) metadata.license = metadata.license || lic[1];
    const rustVersion = coordinateSource.match(/^rust-version\s*=\s*"([^"]+)"/m);
    if (rustVersion) metadata.rustVersion = rustVersion[1];

    const cargoDeps = parseCargoDependencies(cargoToml.content);
    if (!metadata.dependencies?.length && cargoDeps.dependencies.length) {
      metadata.dependencies = limitDeps(cargoDeps.dependencies);
    }
    if (!metadata.devDependencies?.length && cargoDeps.devDependencies.length) {
      metadata.devDependencies = limitDeps(cargoDeps.devDependencies);
    }
  }

  // Python - pyproject.toml
  const pyproject = filesByName.get('pyproject.toml');
  if (pyproject) {
    const projectSection = tomlSection(pyproject.content, 'project');
    const poetrySection = tomlSection(pyproject.content, 'tool.poetry');
    // 优先 [project]，其次 [tool.poetry]，避免 [tool.*] 中的 version 被误用
    const coordinates = projectSection ?? poetrySection ?? pyproject.content;

    const n = coordinates.match(/^name\s*=\s*['"](.+?)['"]/m);
    const ver = coordinates.match(/^version\s*=\s*['"](.+?)['"]/m);
    const desc = coordinates.match(/^description\s*=\s*['"](.+?)['"]/m);
    const lic =
      coordinates.match(/^license\s*=\s*['"](.+?)['"]/m) ??
      coordinates.match(/^license\s*=\s*\{[^}]*text\s*=\s*['"](.+?)['"]/m);
    if (n) {
      metadata.name = metadata.name || n[1];
    }
    metadata.packageManager = metadata.packageManager || 'poetry/pip';
    if (ver) metadata.version = metadata.version || ver[1];
    if (desc) metadata.description = metadata.description || desc[1];
    if (lic) metadata.license = metadata.license || lic[1];

    const pythonVersion =
      projectSection?.match(/^requires-python\s*=\s*['"][^'"]*?(\d+\.\d+)/m) ??
      // Poetry 项目常把版本写在 [tool.poetry.dependencies] python = "^3.11"
      pyproject.content.match(/^python\s*=\s*['"][\^~<>=]*\s*(\d+\.\d+)/m);
    if (pythonVersion) metadata.pythonVersion = pythonVersion[1];

    const pythonDeps = parsePythonDependencies(pyproject.content);
    if (!metadata.dependencies?.length && pythonDeps.length) {
      metadata.dependencies = limitDeps(pythonDeps);
    }
    const poetryDevDeps = parsePoetryDevDependencies(pyproject.content);
    if (!metadata.devDependencies?.length && poetryDevDeps.length) {
      metadata.devDependencies = limitDeps(poetryDevDeps);
    }
    if (!metadata.devDependencies?.length) {
      const optionalDeps = parseOptionalDependencies(pyproject.content);
      if (optionalDeps.length) {
        metadata.devDependencies = limitDeps(optionalDeps);
      }
    }
  }

  // Python - setup.cfg（legacy setuptools 项目）
  const setupCfg = filesByName.get('setup.cfg');
  if (setupCfg) {
    const cfg = parseSetupCfg(setupCfg.content);
    metadata.name = metadata.name || cfg.name;
    metadata.version = metadata.version || cfg.version;
    metadata.description = metadata.description || cfg.description;
    metadata.license = metadata.license || cfg.license;
    if (cfg.pythonVersion) {
      metadata.pythonVersion = metadata.pythonVersion || cfg.pythonVersion;
    }
    metadata.packageManager = metadata.packageManager || 'pip';
    if (!metadata.dependencies?.length && cfg.dependencies.length) {
      metadata.dependencies = limitDeps(cfg.dependencies);
    }
    if (!metadata.devDependencies?.length && cfg.devDependencies.length) {
      metadata.devDependencies = limitDeps(cfg.devDependencies);
    }
  }

  // Python - setup.py（legacy 单文件项目）
  const setupPy = filesByName.get('setup.py');
  if (setupPy) {
    const cfg = parseSetupPy(setupPy.content);
    metadata.name = metadata.name || cfg.name;
    metadata.version = metadata.version || cfg.version;
    metadata.description = metadata.description || cfg.description;
    metadata.license = metadata.license || cfg.license;
    if (cfg.pythonVersion) {
      metadata.pythonVersion = metadata.pythonVersion || cfg.pythonVersion;
    }
    metadata.packageManager = metadata.packageManager || 'pip';
    if (!metadata.dependencies?.length && cfg.dependencies.length) {
      metadata.dependencies = limitDeps(cfg.dependencies);
    }
  }

  // Python - Pipfile
  const pipfile = filesByName.get('pipfile');
  if (pipfile) {
    metadata.packageManager = metadata.packageManager || 'pipenv';
    const pipfileVersion = pipfile.content.match(/^python_(?:full_)?version\s*=\s*['"](\d+\.\d+)/m);
    if (pipfileVersion) metadata.pythonVersion = metadata.pythonVersion || pipfileVersion[1];

    const parsed = parsePipfile(pipfile.content);
    if (!metadata.dependencies?.length && parsed.dependencies.length) {
      metadata.dependencies = limitDeps(parsed.dependencies);
    }
    if (!metadata.devDependencies?.length && parsed.devDependencies.length) {
      metadata.devDependencies = limitDeps(parsed.devDependencies);
    }
  }

  // Python - requirements.txt
  const reqTxt = filesByName.get('requirements.txt');
  if (reqTxt) {
    metadata.packageManager = metadata.packageManager || 'pip';
    const deps = parseRequirements(reqTxt.content);
    if (deps.length && !metadata.dependencies) {
      metadata.dependencies = limitDeps(deps);
    }
  }

  // Python - requirements/<base>.txt（拆分式依赖清单，排除 dev/test 文件）
  if (!metadata.dependencies?.length) {
    const nestedReqs = files.filter((file) => {
      const match = file.path.replace(/\\/g, '/').match(/(^|\/)requirements\/([^/]+)\.txt$/i);
      return match !== null && !/(dev|test|docs?)/i.test(match[2]);
    });
    const deps = [...new Set(nestedReqs.flatMap((file) => parseRequirements(file.content)))];
    if (deps.length) {
      metadata.packageManager = metadata.packageManager || 'pip';
      metadata.dependencies = limitDeps(deps);
    }
  }

  // Python - 锁文件
  if (
    !metadata.packageManager ||
    metadata.packageManager === 'poetry/pip' ||
    metadata.packageManager === 'pip'
  ) {
    if (filesByName.has('uv.lock')) {
      metadata.packageManager = 'uv';
    } else if (filesByName.has('pdm.lock')) {
      metadata.packageManager = 'pdm';
    } else if (filesByName.has('pipfile.lock')) {
      metadata.packageManager = 'pipenv';
    } else if (filesByName.has('poetry.lock')) {
      metadata.packageManager = 'poetry';
    }
  }

  // Java - pom.xml (Maven)
  const pomXml = filesByName.get('pom.xml');
  if (pomXml) {
    const pom = pomXml.content
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<parent>[\s\S]*?<\/parent>/g, '');
    // 仅从项目头部读取坐标，避免把依赖的 <version> 当成本项目版本
    const head = pom.split(/<dependencies\b/)[0];
    const a = head.match(/<artifactId>(.+?)<\/artifactId>/);
    const ver = head.match(/<version>(.+?)<\/version>/);
    if (a && !a[1].includes('$')) {
      metadata.name = metadata.name || a[1];
    }
    if (ver && !ver[1].startsWith('$')) {
      metadata.version = metadata.version || ver[1];
    }
    const javaVersion = pom.match(
      /<(?:maven\.compiler\.(?:source|release)|java\.version)>\s*([\d.]+)\s*</,
    );
    if (javaVersion) metadata.javaVersion = javaVersion[1];
    metadata.packageManager = metadata.packageManager || 'maven';

    const mavenDeps = parseMavenDependencies(pom);
    if (!metadata.dependencies?.length && mavenDeps.dependencies.length) {
      metadata.dependencies = limitDeps(mavenDeps.dependencies);
    }
    if (!metadata.devDependencies?.length && mavenDeps.devDependencies.length) {
      metadata.devDependencies = limitDeps(mavenDeps.devDependencies);
    }
  }

  // Java - build.gradle (Gradle)
  const gradle = filesByName.get('build.gradle') || filesByName.get('build.gradle.kts');
  if (gradle) {
    metadata.packageManager = metadata.packageManager || 'gradle';
    if (!metadata.name) {
      const rootName = gradle.content.match(/rootProject\.name\s*=\s*['"](.+?)['"]/);
      if (rootName) metadata.name = rootName[1];
    }
    if (!metadata.version) {
      const gradleVersion = gradle.content.match(/^version\s*=\s*['"]([^'"]+)['"]/m);
      if (gradleVersion && !gradleVersion[1].includes('$')) {
        metadata.version = gradleVersion[1];
      }
    }
    const javaVersion = gradle.content.match(
      /(?:sourceCompatibility|targetCompatibility|jvmTarget)\s*(?:=\s*(?:JavaVersion\.VERSION_|JvmTarget\.JVM_)?|\.set\(\s*(?:JavaVersion\.VERSION_|JvmTarget\.JVM_)?)['"]?(\d{1,2}(?:_\d{1,2})?)/,
    );
    if (javaVersion) {
      metadata.javaVersion = javaVersion[1].replace('_', '.');
    } else {
      const toolchain = gradle.content.match(/jvmToolchain\(\s*(\d{1,2})/);
      if (toolchain) metadata.javaVersion = toolchain[1];
    }

    const gradleDeps = parseGradleDependencies(gradle.content);
    if (!metadata.dependencies?.length && gradleDeps.dependencies.length) {
      metadata.dependencies = limitDeps(gradleDeps.dependencies);
    }
    if (!metadata.devDependencies?.length && gradleDeps.devDependencies.length) {
      metadata.devDependencies = limitDeps(gradleDeps.devDependencies);
    }
  }

  // Fallback
  if (!metadata.license) {
    metadata.license = detectLicenseFromFile(files);
  }
  if (!metadata.pythonVersion) {
    const pyVersionFile = filesByName.get('.python-version');
    const version =
      pyVersionFile?.content.trim().split(/\s+/)[0] ??
      filesByName.get('.tool-versions')?.content.match(/^python\s+(\d+(?:\.\d+){0,2})/m)?.[1];
    if (version && /^\d+(?:\.\d+){0,2}$/.test(version)) {
      metadata.pythonVersion = version;
    }
  }
  if (!metadata.packageManager) {
    if (filesByName.has('composer.lock')) metadata.packageManager = 'composer';
    else if (filesByName.has('pubspec.lock')) metadata.packageManager = 'pub';
    else if (metadata.nodeVersion) metadata.packageManager = 'npm';
  }
  if (!metadata.name) metadata.name = '待补充';
  if (!metadata.version) metadata.version = '0.1.0';

  return metadata;
}
