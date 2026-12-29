import { build } from 'esbuild'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const version = require('../package-lock.json').packages['node_modules/@stellar/stellar-sdk'].version
const result = await build({
  entryPoints: ['rounds/service.ts'],
  bundle: true,
  platform: 'node',
  target: 'es2022',
  format: 'esm',
  external: ['@stellar/stellar-sdk'],
  write: false,
})
const source = result.outputFiles[0].text.replaceAll(
  '"@stellar/stellar-sdk"',
  '"@stellar/stellar-sdk@' + version + '"',
)
await mkdir('release', { recursive: true })
await writeFile('release/worker.ts', source)
console.log('Generated release/worker.ts for Railway Functions with Stellar SDK', version)
