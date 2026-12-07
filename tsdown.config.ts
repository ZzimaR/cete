import { defineConfig } from 'tsdown'

const CLIENT_PACKAGE_ID = 'dsh-cete'

/**
 * Wraps the compiled CJS browser bundle in DSH's lazy-CJS module loader registration:
 * `window.__ModuleLoader__.load({ id: "dsh-cete", factory: (require) => { ... return module.exports; } });`
 */
function dshClientLoaderWrapper(id: string) {
  return {
    name: 'dsh-client-loader-wrapper',
    renderChunk(code: string) {
      const wrapped = [
        `window.__ModuleLoader__.load({`,
        `  id: ${JSON.stringify(id)},`,
        `  factory: (require) => {`,
        `    var module = { exports: {} };`,
        `    var exports = module.exports;`,
        code,
        `    return module.exports;`,
        `  }`,
        `});`,
        ``,
      ].join('\n')
      return { code: wrapped, map: null }
    },
  }
}

export default defineConfig([
  {
    entry: { index: 'src/host/index.ts' },
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'node22',
    dts: true,
    hash: false,
    clean: true,
    sourcemap: false,
    external: [
      /^@deepseek-ai\//,
      /^node:/,
    ],
  },
  {
    entry: { client: 'src/client/index.tsx' },
    outDir: 'lib',
    format: ['cjs'],
    platform: 'browser',
    target: 'es2022',
    dts: false,
    clean: false,
    sourcemap: false,
    fixedExtension: false,
    outExtensions: () => ({ js: '.js' }),
    external: [
      'react',
      'react/jsx-runtime',
      'react-dom',
      'react-dom/client',
      'zod',
      '@deepseek-ai/cordis',
      '@deepseek-ai/dsh-client-store',
      '@deepseek-ai/dsh-client-ui-slots',
      '@deepseek-ai/dsh-client-ui-primitives',
      '@deepseek-ai/dsh-client-ui-dockkit',
    ],
    plugins: [dshClientLoaderWrapper(CLIENT_PACKAGE_ID)],
  },
])
