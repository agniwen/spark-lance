import { resolve } from 'node:path'
import { precompile } from '@ark/aot/unplugin'
import { defineConfig } from 'electron-vite'
import tailwindcss from '@tailwindcss/vite'
import { getConfig as getRouterConfig, tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [
      precompile.vite({
        members: {
          '~standard': true,
          assert: false,
          meta: false,
          methods: false,
          withContext: false,
          expression: false,
          description: false,
          json: false,
          toJSON: false,
          toJsonSchema: false,
          '~standard.jsonSchema': false
        }
      })
    ]
  },
  preload: {},
  renderer: {
    worker: {
      format: 'es'
    },
    optimizeDeps: {
      exclude: ['@wterm/ghostty']
    },
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [
      tailwindcss(),
      tanstackRouter(getRouterConfig({ autoCodeSplitting: true }, process.cwd())),
      react()
    ]
  }
})
