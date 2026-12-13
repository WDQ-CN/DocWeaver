import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  target: 'es2022',
  // ora 及其依赖为 ESM-only，打包进产物避免 CJS 下 require(esm) 兼容问题
  noExternal: ['ora'],
});
