// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

// Сторож границы «сервер → 'use client'». Серверный компонент, импортирующий значение из
// модуля web/lib с 'use client', получает не значение, а клиентскую ссылку: константа
// GIFT_THRESHOLD_RUB на /ruletka-pravila рендерилась как текст функции-заглушки
// («Attempted to call GIFT_THRESHOLD_RUB() from the server…»). jsdom-тесты страницы это не
// ловят — там директива ничего не значит. Модули web/lib — не компоненты, так что серверному
// коду из них можно брать только типы (`import type`).

const WEB = fileURLToPath(new URL('..', import.meta.url))
const ROOTS = ['app', 'components', 'lib']
const SKIP = /\.test\.tsx?$|[\\/]__tests__[\\/]|[\\/]test-utils?[\\/]/

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(name) && !SKIP.test(path) ? [path] : []
  })
}

const USE_CLIENT = /^(?:\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/))*\s*['"]use client['"]/

function isClientModule(source: string): boolean {
  return USE_CLIENT.test(source)
}

/** Файл модуля `@/lib/...`. */
function resolveLib(spec: string): string | null {
  const base = join(WEB, spec.replace(/^@\//, ''))
  for (const p of [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(p)) return p
  }
  return null
}

/** Импорты значений (не `import type`) из `@/lib/...`. */
function valueLibImports(source: string): string[] {
  const out: string[] = []
  // клауза — `{ … }`, `X`, `X, { … }` или `* as X`; без [\s\S]*?, иначе захват тянется от
  // предыдущего import и `import type` выше маскирует импорт значения
  const re =
    /^import\s+(type\s+)?(\{[^}]*\}|[\w$]+(?:\s*,\s*\{[^}]*\})?|\*\s+as\s+[\w$]+)\s+from\s+['"](@\/lib\/[^'"]+)['"]/gm
  for (const m of source.matchAll(re)) {
    if (m[1]) continue
    const clause = m[2]
    // `import { type A, type B } from` — тоже только типы
    const named = /^\{([\s\S]*)\}$/.exec(clause.trim())
    if (named && named[1].split(',').every((s) => !s.trim() || /^type\s/.test(s.trim()))) {
      continue
    }
    out.push(m[3])
  }
  return out
}

describe('серверный код не берёт значения из модулей web/lib с «use client»', () => {
  it('нет импортов значений из клиентских модулей lib в серверных файлах', () => {
    const problems: string[] = []
    let serverFiles = 0
    for (const file of ROOTS.flatMap((r) => sourceFiles(join(WEB, r)))) {
      const source = readFileSync(file, 'utf8')
      if (isClientModule(source)) continue
      serverFiles += 1
      for (const spec of valueLibImports(source)) {
        const target = resolveLib(spec)
        if (target && isClientModule(readFileSync(target, 'utf8'))) {
          problems.push(`${relative(WEB, file)} → ${spec}`)
        }
      }
    }
    // защита от холостого прогона
    expect(serverFiles).toBeGreaterThan(50)
    expect(problems).toEqual([])
  })

  it('страница правил рулетки берёт порог не из клиентского модуля', () => {
    const page = readFileSync(join(WEB, 'app/[locale]/(public)/ruletka-pravila/page.tsx'), 'utf8')
    expect(isClientModule(page)).toBe(false)
    const clientLibs = valueLibImports(page).filter((spec) => {
      const target = resolveLib(spec)
      return target !== null && isClientModule(readFileSync(target, 'utf8'))
    })
    expect(clientLibs).toEqual([])
  })

  it('разбор импортов: type-only пропускаются, значения ловятся', () => {
    expect(valueLibImports("import type { A } from '@/lib/gift'\n")).toEqual([])
    expect(valueLibImports("import { type A, type B } from '@/lib/gift'\n")).toEqual([])
    expect(valueLibImports("import { GIFT_THRESHOLD_RUB } from '@/lib/gift'\n")).toEqual([
      '@/lib/gift',
    ])
    // `import type` строкой выше не маскирует импорт значения
    expect(
      valueLibImports(
        "import type { Metadata } from 'next'\nimport Link from 'next/link'\nimport { X } from '@/lib/gift'\n",
      ),
    ).toEqual(['@/lib/gift'])
    expect(isClientModule("'use client'\n\nexport const X = 1")).toBe(true)
    expect(isClientModule("// комментарий\n'use client'\n")).toBe(true)
    expect(isClientModule('export const X = 1')).toBe(false)
  })
})
