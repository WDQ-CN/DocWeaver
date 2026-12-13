export interface ScanFileItem {
  path: string;
  content: string;
  language: string;
}

export interface ProjectMetadata {
  name?: string;
  version?: string;
  description?: string;
  license?: string;
  nodeVersion?: string;
  scripts?: Record<string, string>;
  dependencies?: string[];
  devDependencies?: string[];
  packageManager?: string;
  goVersion?: string;
  pythonVersion?: string;
  phpVersion?: string;
  dartVersion?: string;
  javaVersion?: string;
  rustVersion?: string;
  template?: string;
  language?: 'zh' | 'en';
}

export interface ProjectContext {
  tree: string;
  metadata: ProjectMetadata;
  snippets: ScanFileItem[];
  totalTokens: number;
}
