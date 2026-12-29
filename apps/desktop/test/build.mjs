import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

// Bundle the shared runtime for the desktop tests.
await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  stdin: {
    contents: [
      "export { CeteStore, CeteRuntime, registerCeteTools, createCeteFetchRoutes } from '@cete/core/host'",
      "export { localHistory } from './src/runtime/local-history.ts'",
      "export { CeteMemoryService } from '@cete/core/memory/service.ts'",
    ].join('\n'),
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true, platform: 'node', target: 'node22', format: 'esm',
  banner: { js: "import {createRequire as makeRequire} from 'node:module'; const require = makeRequire(import.meta.url)" },
  outfile: 'lib/test-runtime.mjs',
})
