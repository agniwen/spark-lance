import cloudflare from '@cloudflare/oxlint-config'
import { defineConfig } from 'oxlint'

function relativeProcessImport(directories: string): string {
  return `(?:^|/)(?:\\.\\./)+(?:${directories})(?:/|$)`
}

function rootedProcessImport(directories: string): string {
  return `(?:^|/)src/(?:${directories})(?:/|$)`
}

const rendererMessage =
  'Renderer code cannot import the main or preload process. Call the host through src/renderer/src/lib/orpc.ts. Types shared by both processes belong in src/shared.'

const mainMessage = 'Main process code cannot import the renderer or preload.'

const preloadMessage =
  'Preload only forwards the MessagePort. It cannot import the main or renderer process.'

const sharedMessage = 'Shared code cannot import main, renderer, preload, or electron.'

const zodPaths = [
  {
    name: 'zod',
    message:
      'Import the schema functions you use from zod/mini. The zod barrel pulls the classic API into the main bundle. See AGENTS.md.'
  },
  {
    name: 'zod/mini',
    importNames: ['z'],
    message:
      'Import zod/mini functions by name. The z object keeps the whole mini API. See AGENTS.md.'
  }
]

function restrictedImports(
  patterns: ReadonlyArray<{
    group?: ReadonlyArray<string>
    regex?: string
    message: string
  }>
): ['error', { paths: typeof zodPaths; patterns: typeof patterns }] {
  return ['error', { paths: zodPaths, patterns }]
}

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
    'laststance/no-direct-use-effect': 'error',
    'no-restricted-imports': restrictedImports([])
  },
  overrides: [
    {
      files: ['src/renderer/**/*.{ts,tsx}'],
      rules: {
        'no-restricted-imports': restrictedImports([
          { group: ['electron', 'electron/*'], message: rendererMessage },
          { regex: relativeProcessImport('main|preload'), message: rendererMessage },
          { regex: rootedProcessImport('main|preload'), message: rendererMessage }
        ])
      }
    },
    {
      files: ['src/main/**/*.ts'],
      rules: {
        'no-restricted-imports': restrictedImports([
          { group: ['@renderer', '@renderer/*'], message: mainMessage },
          { regex: relativeProcessImport('renderer|preload'), message: mainMessage },
          { regex: rootedProcessImport('renderer|preload'), message: mainMessage }
        ])
      }
    },
    {
      files: ['src/preload/**/*.ts'],
      rules: {
        'no-restricted-imports': restrictedImports([
          { group: ['@renderer', '@renderer/*'], message: preloadMessage },
          { regex: relativeProcessImport('main|renderer'), message: preloadMessage },
          { regex: rootedProcessImport('main|renderer'), message: preloadMessage }
        ])
      }
    },
    {
      // Upstream coss composer sources. Keep them close to the registry so they can be updated.
      files: [
        'src/renderer/src/components/ui/composer.tsx',
        'src/renderer/src/hooks/use-composer-editor.ts',
        'src/renderer/src/lib/composer-*.ts'
      ],
      rules: {
        'no-restricted-imports': restrictedImports([
          { group: ['electron', 'electron/*'], message: rendererMessage },
          { regex: relativeProcessImport('main|preload'), message: rendererMessage },
          { regex: rootedProcessImport('main|preload'), message: rendererMessage }
        ]),
        '@nkzw/no-instanceof': 'off',
        '@nkzw/require-use-effect-arguments': 'off',
        curly: 'off',
        'import/consistent-type-specifier-style': 'off',
        'laststance/no-direct-use-effect': 'off',
        'quality/no-conditional-empty-object-spread': 'off',
        'react-hooks/exhaustive-deps': 'off',
        'react/immutability': 'off',
        'react/refs': 'off',
        'react/set-state-in-effect': 'off',
        'typescript/array-type': 'off',
        'typescript/no-unnecessary-type-assertion': 'off',
        'typescript/no-unsafe-assignment': 'off',
        'typescript/no-unsafe-member-access': 'off',
        'unicorn/consistent-function-scoping': 'off',
        'unicorn/numeric-separators-style': 'off',
        'unicorn/prefer-at': 'off',
        'unicorn/prefer-string-replace-all': 'off'
      }
    },
    {
      files: ['src/shared/**/*.ts'],
      rules: {
        'no-restricted-imports': restrictedImports([
          {
            group: ['electron', 'electron/*', '@renderer', '@renderer/*'],
            message: sharedMessage
          },
          { regex: relativeProcessImport('main|renderer|preload'), message: sharedMessage },
          { regex: rootedProcessImport('main|renderer|preload'), message: sharedMessage }
        ])
      }
    }
  ]
})
