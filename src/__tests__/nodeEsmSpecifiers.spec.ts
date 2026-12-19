import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { withCjsDeclarations, withNodeEsmSpecifiers } from '../../build/nodeEsmSpecifiers'

// What `vite-plugin-dts` emits: `./X.vue` next to `X.vue.d.ts`, extensionless
// files and a directory with an index.
const emitted: Record<string, string> = {
  'package.json': '{ "type": "module" }',
  'index.d.ts': [
    "export { default as Widget } from './Widget.vue';",
    "export type { WidgetProps } from './Widget.vue';",
    "export { en, ru } from './locale';",
    "export { Controller } from './engine';",
    "export { toMarkdown } from './engine/toMarkdown';",
    "export type Late = import('./types').Late;",
    '',
  ].join('\n'),
  'Widget.vue.d.ts': "import { Controller } from './engine';\nexport interface WidgetProps { controller?: Controller }\ndeclare const _default: { props: WidgetProps };\nexport default _default;\n",
  'locale.d.ts': 'export declare const en: string;\nexport declare const ru: string;\n',
  'types.d.ts': 'export interface Late { n: number }\n',
  'engine/index.d.ts': "export { Controller } from './controller';\n",
  'engine/controller.d.ts': 'export declare class Controller { run(): void }\n',
  'engine/toMarkdown.d.ts': 'export declare function toMarkdown(html: string): string;\n',
}

function diagnostics(dir: string): string[] {
  const program = ts.createProgram([join(dir, 'index.d.ts')], {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true,
    noEmit: true,
    skipLibCheck: false,
    types: [],
  })
  return ts.getPreEmitDiagnostics(program).map((d) => `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`)
}

describe('withNodeEsmSpecifiers', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'wysiwyg-dts-'))
    for (const [name, content] of Object.entries(emitted)) {
      mkdirSync(join(dir, name, '..'), { recursive: true })
      writeFileSync(join(dir, name), content)
    }
  })

  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('the emitted declarations do not resolve under nodenext (the fixture is faithful)', () => {
    const errors = diagnostics(dir)
    expect(errors.some((e) => e.startsWith('TS2834'))).toBe(true)
  })

  it('resolve under nodenext once rewritten', () => {
    withNodeEsmSpecifiers(dir)
    expect(diagnostics(dir)).toEqual([])
  })

  it('gives each specifier the extension of the declaration file that exists', () => {
    withNodeEsmSpecifiers(dir)
    const index = readFileSync(join(dir, 'index.d.ts'), 'utf8')
    expect(index).toContain("from './Widget.vue.js'")
    expect(index).toContain("from './locale.js'")
    expect(index).toContain("from './engine/index.js'")
    expect(index).toContain("from './engine/toMarkdown.js'")
    expect(index).toContain("import('./types.js')")
    expect(readFileSync(join(dir, 'engine/index.d.ts'), 'utf8')).toContain("from './controller.js'")
  })

  it('is idempotent', () => {
    withNodeEsmSpecifiers(dir)
    const once = readFileSync(join(dir, 'index.d.ts'), 'utf8')
    withNodeEsmSpecifiers(dir)
    expect(readFileSync(join(dir, 'index.d.ts'), 'utf8')).toBe(once)
  })

  it('refuses a specifier with no declaration file behind it', () => {
    writeFileSync(join(dir, 'broken.d.ts'), "export * from './missing';\n")
    expect(() => withNodeEsmSpecifiers(dir)).toThrow(/no declaration file for '\.\/missing'/)
  })
})

describe('withCjsDeclarations', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'wysiwyg-cts-'))
    for (const [name, content] of Object.entries(emitted)) {
      mkdirSync(join(dir, name, '..'), { recursive: true })
      writeFileSync(join(dir, name), content)
    }
    withNodeEsmSpecifiers(dir)
    withCjsDeclarations(dir)
    writeFileSync(join(dir, 'package.json'), '{ "type": "module" }')
  })

  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function consumer(source: string): string[] {
    const file = join(dir, 'consumer.cts')
    writeFileSync(file, source)
    const program = ts.createProgram([file], {
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      strict: true,
      noEmit: true,
      types: [],
    })
    return ts.getPreEmitDiagnostics(program).map((d) => `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`)
  }

  it('writes a .d.cts twin that points at .cjs', () => {
    const twin = readFileSync(join(dir, 'index.d.cts'), 'utf8')
    expect(twin).toContain("from './Widget.vue.cjs'")
    expect(twin).toContain("from './engine/index.cjs'")
    expect(twin).not.toMatch(/from '\.[^']*\.js'/)
  })

  it('types a CommonJS consumer under nodenext', () => {
    const errors = consumer("import { Controller, toMarkdown } from './index.cjs';\nconst c: Controller = new Controller();\nc.run();\nconst s: string = toMarkdown('');\nvoid s;\n")
    expect(errors).toEqual([])
  })

  it('does not fall back to any', () => {
    const errors = consumer("import { toMarkdown } from './index.cjs';\nconst n: number = toMarkdown('');\nvoid n;\n")
    expect(errors.some((e) => e.startsWith('TS2322'))).toBe(true)
  })
})
