import { local } from './server/local.ts'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'orbit-social',
      configureServer(server) {
        server.middlewares.use('/api/social', local)
      },
      configurePreviewServer(server) {
        server.middlewares.use('/api/social', local)
      },
    },
  ],
  server: {
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem,key,secret}', '**/.git/**', '**/.local/**', '**/release/**'],
    },

    watch: {
      ignored: [
        '**/contract/target/**',
        '**/contract/test_snapshots/**',
        '**/contract-v4/target/**',
        '**/contract-v4/test_snapshots/**',
        '**/.local/**',
      ],
    },
  },
  build: { target: 'es2022' },
})
