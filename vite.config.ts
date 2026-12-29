import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react()],
  server: {
    watch: { ignored: ['**/contract/target/**', '**/contract/test_snapshots/**', '**/.local/**'] },
  },
  build: { target: 'es2022' },
})
