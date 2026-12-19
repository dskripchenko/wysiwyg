import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'

// `vite-plugin-dts` leaves relative specifiers the way `moduleResolution: bundler`
// reads them: without an extension, and `./X.vue`. Under node16/nodenext a host
// does not resolve those (TS2834, and TS2307 for `.vue`, which it takes for
// `X.d.vue.ts`), and every export of the package falls back to `any`. Giving
// each specifier the `.js` extension of the declaration file that exists
// (`X.vue.d.ts` for `./X.vue.js`) is read by both resolutions.
const specifier = /(\bfrom\s+|\bimport\()(['"])(\.{1,2}\/[^'"]*)\2/g

export function withNodeEsmSpecifiers(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      withNodeEsmSpecifiers(path)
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

// A `require()` host under node16 reads `dist/index.d.ts` as ESM (the package is
// `"type": "module"`) and reports "Masquerading as ESM". Each declaration gets a
// `.d.cts` twin whose relative specifiers point at `.cjs`, which resolves to
// the twin of the same name.
export function withCjsDeclarations(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      withCjsDeclarations(path)
    } else if (entry.name.endsWith('.d.ts')) {
      const source = readFileSync(path, 'utf8')
      const twin = source.replace(specifier, (whole, lead: string, quote: string, spec: string) =>
        spec.endsWith('.js') ? `${lead}${quote}${spec.slice(0, -3)}.cjs${quote}` : whole,
      )
      writeFileSync(path.replace(/\.d\.ts$/, '.d.cts'), twin)
    }
  }
}
