import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import dts from 'vite-plugin-dts'

// The toolbar icons are bundled (no `lucide-vue-next` in a CDN import map); their license goes with them.
const lucideLicense = readFileSync(resolve(__dirname, 'node_modules/lucide-vue-next/LICENSE'), 'utf8').trim()
const lucideBanner = `/*! Includes icons from lucide-vue-next (https://lucide.dev)\n${lucideLicense.replace(/\*\//g, '* /')}\n*/`

// `vite-plugin-dts` leaves relative specifiers the way `moduleResolution: bundler`
// reads them: without an extension, and `./X.vue`. Under node16/nodenext a host
// does not resolve those (TS2834, and TS2307 for `.vue`, which it takes for
// `X.d.vue.ts`), and every export of the package falls back to `any`. Giving
// each specifier the `.js` extension of the declaration file that exists
// (`X.vue.d.ts` for `./X.vue.js`) is read by both resolutions.
function withNodeEsmSpecifiers(dir: string): void {
  const specifier = /(\bfrom\s+|\bimport\()(['"])(\.{1,2}\/[^'"]*)\2/g
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) {
        walk(path)
      } else if (entry.name.endsWith('.d.ts')) {
        const source = readFileSync(path, 'utf8')
        const rewritten = source.replace(specifier, (whole, lead: string, quote: string, spec: string) => {
          const target = resolve(dirname(path), spec)
          if (existsSync(`${target}.d.ts`)) return `${lead}${quote}${spec}.js${quote}`
          if (existsSync(join(target, 'index.d.ts'))) return `${lead}${quote}${spec}/index.js${quote}`
          if (/\.(js|mjs|cjs|json)$/.test(spec)) return whole
          throw new Error(`${path}: no declaration file for '${spec}'`)
        })
        if (rewritten !== source) writeFileSync(path, rewritten)
      }
    }
  }
  walk(dir)
}

export default defineConfig({
  // Keep the /*! license banner through minification.
  esbuild: { legalComments: 'inline' },
  plugins: [
    vue(),
    dts({
      tsconfigPath: resolve(__dirname, 'tsconfig.json'),
      include: ['src/**/*.ts', 'src/**/*.vue'],
      copyDtsFiles: false,
      afterBuild: () => withNodeEsmSpecifiers(resolve(__dirname, 'dist')),
    }),
  ],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  build: {
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      name: 'DskripchenkoWysiwyg',
      formats: ['es', 'cjs'],
      fileName: (format) => `index.${format === 'es' ? 'mjs' : 'cjs'}`,
      cssFileName: 'style',
    },
    rollupOptions: {
      external: [
        'vue',
        // UidIcon from @dskripchenko/ui is the host's peer dependency and is
        // not bundled. When a host does not use the ui kit the import stays at
        // run time and the component degrades gracefully (see the fallback in
        // DskWysiwygToolbar).
        /^@dskripchenko\/ui($|\/)/,
        // The tokenizer is a dependency: a host bundles it once for everything that highlights.
        '@dskripchenko/syntax',
        // Formulas: a dependency too, bundled once by the host.
        '@dskripchenko/math',
      ],
      output: {
        banner: lucideBanner,
        globals: {
          vue: 'Vue',
        },
      },
    },
    sourcemap: true,
    target: 'es2022',
  },
  test: {
    globals: true,
    environment: 'jsdom',
  },
})
