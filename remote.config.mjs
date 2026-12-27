import { defineConfig } from '@rsbuild/core'
import { pluginReact } from '@rsbuild/plugin-react'
import { pluginModuleFederation } from '@module-federation/rsbuild-plugin'

export default defineConfig({
  source: { entry: {} },
  output: { distPath: { root: 'dist/mf' }, assetPrefix: 'auto' },
  server: { publicDir: false, cors: { origin: ['http://127.0.0.1:8127', 'http://127.0.0.1:8128'] } },
  tools: { rspack: { output: { uniqueName: 'notes' } } },
  plugins: [
    pluginReact(),
    pluginModuleFederation({
      name: 'notes',
      filename: 'remote.js',
      manifest: true,
      dts: false,
      shared: {},
      exposes: { './Module': './src/Module.jsx' },
    }),
  ],
})
