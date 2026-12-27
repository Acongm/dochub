import { defineConfig } from '@rsbuild/core'
import { pluginReact } from '@rsbuild/plugin-react'

export default defineConfig({
  source: { entry: { index: './src/main.jsx' } },
  html: { title: '笔记 · Acongm', favicon: './public/brand.jpg' },
  plugins: [pluginReact()],
  server: {
    proxy: { '/api/notes': { target: process.env.NOTES_API || 'http://127.0.0.1:3100', changeOrigin: true } },
  },
})
