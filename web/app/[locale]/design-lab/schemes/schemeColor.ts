// Пересчёт цветов для стенда схем: OKLCH ↔ sRGB и контраст по WCAG 2.1.
// Формулы — из спецификации OKLab (Björn Ottosson).

/** Цвет в OKLCH: светлота 0–1, насыщенность 0–0.4, тон 0–360. */
export type Lch = readonly [l: number, c: number, h: number]

type Rgb = [r: number, g: number, b: number]

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

function toLinearRgb([l, c, h]: Lch): Rgb {
  const rad = (h * Math.PI) / 180
  const a = c * Math.cos(rad)
  const b = c * Math.sin(rad)
  const lc = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const mc = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const sc = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc,
    -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc,
    -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc,
  ]
}

const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

/** Цвет вне охвата sRGB обрезается по каналам. */
export function lchToHex(color: Lch): string {
  return (
    '#' +
    toLinearRgb(color)
      .map((channel) =>
        Math.round(encode(clamp01(channel)) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

export function hexToLch(hex: string): Lch {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) throw new Error(`Ожидался цвет вида #rrggbb, получено: ${hex}`)
  const value = parseInt(match[1], 16)
  const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) =>
    decode(channel / 255),
  )
  const lc = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const mc = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const sc = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const l = 0.2104542553 * lc + 0.793617785 * mc - 0.0040720468 * sc
  const a = 1.9779984951 * lc - 2.428592205 * mc + 0.4505937099 * sc
  const bb = 0.0259040371 * lc + 0.7827717662 * mc - 0.808675766 * sc
  const c = Math.hypot(a, bb)
  const h = c < 0.0005 ? 0 : ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360
  return [round(l, 3), round(c, 3), round(h, 1)]
}

const round = (value: number, digits: number) => Number(value.toFixed(digits))

/**
 * Приводит цвет к охвату sRGB так же, как его обрежет экран: по каналам.
 * Без этого значения вроде oklch(1 0.25 134) разные браузеры рисуют по-разному
 * (Safari сведёт его к белому), и на сайте цвет не совпадёт с увиденным на стенде.
 */
export function toGamut(color: Lch): Lch {
  const [r, g, b] = toLinearRgb(color)
  const inside = [r, g, b].every((channel) => channel >= -0.0005 && channel <= 1.0005)
  return inside ? color : hexToLch(lchToHex(color))
}

export function lchToCss([l, c, h]: Lch): string {
  return `oklch(${round(l, 3)} ${round(c, 3)} ${round(h, 1)})`
}

function luminance(color: Lch): number {
  const [r, g, b] = toLinearRgb(color).map(clamp01)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Контраст двух цветов, от 1 до 21. */
export function contrast(first: Lch, second: Lch): number {
  const [hi, lo] = [luminance(first), luminance(second)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

export const WHITE: Lch = [1, 0, 0]
export const INK: Lch = [0.2, 0.04, 295]

/** Цвет текста на заливке: белый или чернила — что контрастнее. */
export function textOn(fill: Lch): Lch {
  return contrast(WHITE, fill) >= contrast(INK, fill) ? WHITE : INK
}
