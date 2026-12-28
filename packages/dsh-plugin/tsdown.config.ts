import { fileURLToPath } from 'node:url'
import { defineConfig, type Options } from 'tsdown'

const CLIENT_PACKAGE_ID = 'dsh-cete'

// tsdown 0.12 emits empty legacy options that Rolldown 1 no longer accepts.
const inputOptions: Options['inputOptions'] = options => {
  for (const key of ['define', 'inject']) {
    const value = Reflect.get(options, key)
    if (value && !Object.keys(value).length) Reflect.deleteProperty(options, key)
  }
}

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

/** Diagrams ship without the ELK layout engine and KaTeX, which would double the size of the file. */
const omitOptionalMermaid = {
  name: 'omit-optional-mermaid',
  resolveId: (id: string) => id === 'katex' || id.startsWith('elkjs') ? fileURLToPath(import.meta.resolve('@cete/workbench/diagram/omitted')) : null,
}

export default defineConfig([
  {
    entry: { index: 'src/index.ts' },
    // DSH classifies middleware and tool errors by instanceof HarnessError.
    plugins: [{
      name: 'dsh-error-identity',
      resolveId(id: string) {
        if (id === './error-base.ts') return fileURLToPath(new URL('./src/error-base.ts', import.meta.url))
      },
    }],
    inputOptions,
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'node22',
    dts: { resolve: [/^@cete\//] },
    hash: false,
    clean: true,
    sourcemap: false,
    external: [
      /^@deepseek-ai\//,
      /^node:/,
      '@huggingface/transformers', // Optional host-side runtime for local models.
    ],
  },
  {
    entry: { client: 'src/client.tsx' },
    inputOptions,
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
  {
    entry: { diagram: fileURLToPath(import.meta.resolve('@cete/workbench/diagram/asset')) },
    inputOptions,
    outputOptions: { codeSplitting: false, entryFileNames: '[name].js' },
    outDir: 'lib',
    format: ['iife'],
    platform: 'browser',
    target: 'es2022',
    dts: false,
    clean: false,
    sourcemap: false,
    minify: true,
    noExternal: /.*/,
    plugins: [omitOptionalMermaid],
  },
])
