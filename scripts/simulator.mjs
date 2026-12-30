import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
const built = await build({
  stdin: {
    contents: `
import { createRoot } from 'react-dom/client'
import './src/design.css'
import './src/app.css'
import './src/orbit.css'
import {Simulator} from './src/Simulator'
createRoot(document.getElementById('main')).render(<Simulator/>)
`,
    loader: 'tsx',
    resolveDir: process.cwd(),
  },
  jsx: 'automatic',
  write: false,
  bundle: true,
  minify: true,
  platform: 'browser',
  outfile: 'release/v4-preview.js',
  loader: { '.woff2': 'dataurl' },
  legalComments: 'inline',
})
const js = built.outputFiles.find((f) => f.path.endsWith('.js')).text
const css = built.outputFiles.find((f) => f.path.endsWith('.css')).text
const licenses = [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  '@fontsource-variable/inter',
  '@fontsource-variable/manrope',
]
const notices = await Promise.all(
  ['LICENSE', ...licenses.map((name) => 'node_modules/' + name + '/LICENSE')].map(
    async (path) => path + '\n' + (await readFile(path, 'utf8')),
  ),
)
await mkdir('release', { recursive: true })
await writeFile(
  'release/orbit-v4.html',
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:"><title>Orbit v4 · Trade simulator</title><style>${css}</style></head><body><main id="main"></main><script>${js.replaceAll('</script>', '<\\/script>')}</script><pre hidden>${notices.join('\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</pre></body></html>`,
)
