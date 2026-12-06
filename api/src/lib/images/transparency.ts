// Фото «без фона» для карточек каталога: коробка на прозрачном поле. Витрина
// ставит такое фото «как набор» (выступает над карточкой, без белой рамки),
// поэтому api помечает фото при сохранении товара — product_images.transparent.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { UPLOADS_DIR } from '../storage/index.js'

// Считаем по уменьшенной копии: точность не нужна, нужна скорость на 2-мегабайтных PNG.
const SAMPLE_SIDE = 64
// Пиксель «прозрачный», если альфа почти ноль.
const ALPHA_CUTOFF = 16
// У вырезанных коробок прозрачно 30–50% кадра. Доля ниже 5% — это фото с фоном
// и случайной прозрачной кромкой, а не фото без фона.
const MIN_TRANSPARENT_SHARE = 0.05

/**
 * true — у фото заметная доля прозрачных пикселей (фото без фона). Файл, который
 * не читается как картинка, — null: «не проверено», пересчёт попробует снова.
 */
export async function isCutoutImage(input: Buffer): Promise<boolean | null> {
  try {
    const meta = await sharp(input).metadata()
    if (!meta.hasAlpha) return false
    const alpha = await sharp(input)
      .resize(SAMPLE_SIDE, SAMPLE_SIDE, { fit: 'fill', kernel: 'nearest' })
      .ensureAlpha()
      .extractChannel('alpha')
      .raw()
      .toBuffer()
    let transparent = 0
    for (const a of alpha) if (a < ALPHA_CUTOFF) transparent++
    return transparent / alpha.length >= MIN_TRANSPARENT_SHARE
  } catch {
    return null
  }
}

/**
 * Прозрачность фото по его url. Проверяем только свои файлы из /uploads (их
 * кладёт медиатека); прочие url, отсутствующий файл и попытка выйти за папку
 * uploads — null, «не проверено».
 */
export async function detectUploadTransparency(
  url: string,
  baseDir: string = UPLOADS_DIR,
): Promise<boolean | null> {
  if (!url.startsWith('/uploads/')) return null
  let relative: string
  try {
    relative = decodeURIComponent(url.slice('/uploads/'.length).split(/[?#]/)[0])
  } catch {
    return null
  }
  const root = path.resolve(baseDir)
  const file = path.resolve(root, relative)
  if (!file.startsWith(root + path.sep)) return null
  let buffer: Buffer
  try {
    buffer = await readFile(file)
  } catch {
    return null
  }
  return isCutoutImage(buffer)
}
