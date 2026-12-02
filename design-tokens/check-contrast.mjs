// Проверка контраста пар токенов по WCAG 2.1 (AA: 4.5 для текста, 3 — для рамок
// и крупного текста; порог — третий элемент пары).
// Читает tokens.css, поэтому новые темы проверяются без правок скрипта.
// Запуск: npm test -w design-tokens
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')

/** Блоки вида `selector { --a: b; }` → Map(selector → Map(name → value)). */
function parseBlocks(source) {
  const blocks = new Map()
  for (const match of source.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const vars = new Map()
    for (const decl of match[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      vars.set(decl[1], decl[2].trim())
    }
    blocks.set(match[1].trim().replace(/\s+/g, ' '), vars)
  }
  return blocks
}

const blocks = parseBlocks(css)
const root = blocks.get(':root')

function resolve(value, scope) {
  const ref = /^var\((--[\w-]+)\)$/.exec(value)
  if (!ref) return value
  const next = scope.get(ref[1]) ?? root.get(ref[1])
  if (!next) throw new Error(`Нет токена ${ref[1]}`)
  return resolve(next, scope)
}

/** oklch(L C H) → относительная яркость sRGB. */
function luminance(color) {
  const m = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(color)
  if (!m) throw new Error(`Ожидался непрозрачный oklch(), получено: ${color}`)
  const [L, C, H] = [Number(m[1]), Number(m[2]), (Number(m[3]) * Math.PI) / 180]
  const a = C * Math.cos(H)
  const b = C * Math.sin(H)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const clamp = (v) => Math.min(1, Math.max(0, v))
  const r = clamp(4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s)
  const g = clamp(-1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s)
  const bl = clamp(-0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s)
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl
}

function contrast(fg, bg) {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const pairs = [
  ['--x-ink', '--x-paper'],
  ['--x-ink-2', '--x-paper'],
  ['--x-ink-3', '--x-paper'],
  ['--x-ink-2', '--x-paper-2'],
  ['--x-on-night', '--x-night'],
  ['--x-on-night', '--x-night-2'],
  // Рамки редкостей рулетки — не текст, а граница элемента интерфейса: порог 3.
  // Рамка лежит между секцией (--x-night) и заливкой карточки (--x-night-2).
  ['--x-tier-common', '--x-night', 3],
  ['--x-tier-uncommon', '--x-night', 3],
  ['--x-tier-rare', '--x-night', 3],
  ['--x-tier-epic', '--x-night', 3],
  ['--x-tier-legendary', '--x-night', 3],
  ['--x-tier-common', '--x-night-2', 3],
  ['--x-tier-uncommon', '--x-night-2', 3],
  ['--x-tier-rare', '--x-night-2', 3],
  ['--x-tier-epic', '--x-night-2', 3],
  ['--x-tier-legendary', '--x-night-2', 3],
]
// Акцент на фоне схемы используется только для крупного и полужирного текста и для
// элементов интерфейса, поэтому для него порог 3.
const themePairs = [
  ['--x-ink', '--theme-bg'],
  ['--x-ink-2', '--theme-bg'],
  ['--theme-accent', '--theme-bg', 3],
  ['--theme-on-accent', '--theme-accent'],
  ['--theme-on-counter', '--theme-counter'],
]

const scopes = [[':root', root]]
for (const [selector, vars] of blocks) {
  if (/^\[data-theme='[\w-]+'\]$/.test(selector)) scopes.push([selector, vars])
}

let failed = 0
function check(label, fgName, bgName, scope, min = 4.5) {
  const ratio = contrast(resolve(`var(${fgName})`, scope), resolve(`var(${bgName})`, scope))
  const ok = ratio >= min
  if (!ok) failed += 1
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${ratio.toFixed(2).padStart(5)}  ${label}  ${fgName} на ${bgName}`,
  )
}

for (const [fg, bg, min] of pairs) check(':root', fg, bg, root, min)
for (const [selector, scope] of scopes) {
  for (const [fg, bg, min] of themePairs) check(selector, fg, bg, scope, min)
}

if (failed > 0) {
  console.error(`\nНе проходят AA: ${failed}`)
  process.exit(1)
}
console.log('\nВсе пары проходят AA.')
