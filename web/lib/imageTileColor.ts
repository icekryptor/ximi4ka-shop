// Цвет плитки под картинку: подпись под фото продолжает фон рендера, и плитка
// читается одним цветным блоком. Рендеры реактивов стоят на однотонном или
// градиентном фоне, склянка — по центру, поэтому пробы у левого и правого краёв
// низа дают цвет фона, а не стекла.

export type Rgb = readonly [number, number, number]

/** Фон подписи (CSS background) и тон текста: `dark` — фон тёмный, текст белый. */
export interface TileColor {
  background: string
  dark: boolean
}

// Чернила дизайн-системы (--x-ink, oklch(0.2 0.04 295)) в относительной яркости.
const INK_LUMINANCE = 0.0215

function channel(value: number): number {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** Относительная яркость sRGB по WCAG 2.1. */
export function relativeLuminance([r, g, b]: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

function css(rgb: Rgb): string {
  const [r, g, b] = rgb.map((v) => Math.round(v))
  return `rgb(${r}, ${g}, ${b})`
}

const MIN_CONTRAST = 4.5 // WCAG AA для обычного текста

function mix(rgb: Rgb, target: number, t: number): Rgb {
  return [
    rgb[0] + (target - rgb[0]) * t,
    rgb[1] + (target - rgb[1]) * t,
    rgb[2] + (target - rgb[2]) * t,
  ]
}

function worstContrast(edges: readonly Rgb[], text: number): number {
  return Math.min(...edges.map((c) => contrast(relativeLuminance(c), text)))
}

/**
 * Насколько (0…1) подмешать к фону белый под чернила или чёрный под белый текст,
 * чтобы оба конца градиента дали AA. Рендеры бывают «средних» тонов, на которых
 * не читается ни то ни другое: тогда фон подписи чуть отходит от картинки.
 */
function shiftFor(edges: readonly Rgb[], dark: boolean): number {
  for (let t = 0; t <= 1; t += 0.02) {
    const shifted = edges.map((c) => mix(c, dark ? 0 : 255, t))
    if (worstContrast(shifted, dark ? 1 : INK_LUMINANCE) >= MIN_CONTRAST) return t
  }
  return 1
}

/**
 * Градиент слева направо между пробами фона и тон текста. Берётся тот тон
 * (чернила или белый), которому нужно меньше сдвигать фон до AA; при равенстве —
 * с лучшим худшим контрастом.
 */
export function tileColorFromEdges(left: Rgb, right: Rgb): TileColor {
  const edges = [left, right]
  const inkShift = shiftFor(edges, false)
  const whiteShift = shiftFor(edges, true)
  const dark =
    whiteShift < inkShift ||
    (whiteShift === inkShift && worstContrast(edges, 1) > worstContrast(edges, INK_LUMINANCE))
  const t = dark ? whiteShift : inkShift
  const [l, r] = edges.map((c) => mix(c, dark ? 0 : 255, t))
  return { background: `linear-gradient(90deg, ${css(l)}, ${css(r)})`, dark }
}

// Пробы: по 20% ширины у левого и правого краёв (с отступом 8% — у рендеров
// бывают скруглённые прозрачные углы), по высоте 84–92%, ниже тени склянки.
const PATCH = { inset: 0.08, width: 0.2, top: 0.84, height: 0.08 }

// Картинка сжимается целиком до SAMPLE×SAMPLE, пробы усредняются вручную.
// Сжимать сразу каждую пробу в один пиксель (drawImage с исходным
// прямоугольником) нельзя: Chrome берёт не среднее по прямоугольнику, и правая
// проба на проде выходила заметно светлее картинки.
const SAMPLE = 32

function averagePatch(
  data: ArrayLike<number>,
  size: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
): Rgb | null {
  let r = 0
  let g = 0
  let b = 0
  let weight = 0
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const i = (y * size + x) * 4
      const a = data[i + 3]
      r += data[i] * a
      g += data[i + 1] * a
      b += data[i + 2] * a
      weight += a
    }
  }
  if (!weight) return null
  return [Math.round(r / weight), Math.round(g / weight), Math.round(b / weight)]
}

/**
 * Средний цвет проб у левого и правого краёв низа по RGBA-пикселям квадратной
 * картинки size×size. Прозрачные пиксели не учитываются; null — проба целиком
 * прозрачная.
 */
export function averageEdgePatches(
  data: ArrayLike<number>,
  size: number,
): { left: Rgb; right: Rgb } | null {
  const pw = Math.max(1, Math.round(size * PATCH.width))
  const ph = Math.max(1, Math.round(size * PATCH.height))
  const y = Math.round(size * PATCH.top)
  const inset = Math.round(size * PATCH.inset)
  const left = averagePatch(data, size, inset, y, pw, ph)
  const right = averagePatch(data, size, size - inset - pw, y, pw, ph)
  return left && right ? { left, right } : null
}

/**
 * Цвет фона у левого и правого краёв низа загруженной картинки. null — картинка
 * ещё не загружена, нет canvas (тесты) или пиксели читать нельзя (чужой домен).
 */
export function sampleEdgeColors(img: HTMLImageElement): { left: Rgb; right: Rgb } | null {
  if (!img.naturalWidth || !img.naturalHeight) return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = SAMPLE
    canvas.height = SAMPLE
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE)
    return averageEdgePatches(ctx.getImageData(0, 0, SAMPLE, SAMPLE).data, SAMPLE)
  } catch {
    return null
  }
}
