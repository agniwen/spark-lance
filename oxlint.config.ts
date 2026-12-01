import cloudflare from '@cloudflare/oxlint-config'
import { defineConfig } from 'oxlint'

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [...cloudflare.ignorePatterns, 'src/renderer/src/route-tree.gen.ts'],
  jsPlugins: [
    {
      name: 'laststance',
      specifier: '@laststance/react-next-eslint-plugin'
    }
  ],
  rules: {
    // Components must not call useEffect directly. Custom hooks still can.
    'laststance/no-direct-use-effect': 'error'
  }
})
