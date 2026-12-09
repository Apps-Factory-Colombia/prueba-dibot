import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const apiProxyTarget = process.env.DIBOT_API_PROXY_TARGET?.trim() || 'http://127.0.0.1:3001'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(),tailwindcss()],
  server: {
    proxy: {
      '/api': apiProxyTarget,
    },
  },
  build: {
    reportCompressedSize: false,
    sourcemap: false,
  },
})
