import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { detectUploadTransparency, isCutoutImage } from './transparency.js'

// Квадрат 200×200: цветной «набор» в центре на прозрачном поле.
async function cutoutPng(boxShare = 0.6): Promise<Buffer> {
  const side = Math.round(200 * Math.sqrt(boxShare))
  const box = await sharp({
    create: { width: side, height: side, channels: 4, background: '#ff3399' },
  })
    .png()
    .toBuffer()
  return sharp({
    create: { width: 200, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: box, gravity: 'center' }])
    .png()
    .toBuffer()
}

const opaque = (format: 'png' | 'webp' | 'jpeg', channels: 3 | 4 = 4) =>
  sharp({ create: { width: 200, height: 200, channels, background: '#7744cc' } })
    .toFormat(format)
    .toBuffer()

describe('isCutoutImage', () => {
  it('фото без фона (прозрачное поле вокруг коробки) — да', async () => {
    expect(await isCutoutImage(await cutoutPng())).toBe(true)
    expect(
      await isCutoutImage(
        await sharp(await cutoutPng())
          .webp({ lossless: true })
          .toBuffer(),
      ),
    ).toBe(true)
  })

  it('PNG с альфа-каналом, но целиком непрозрачный (фон закрашен) — нет', async () => {
    expect(await isCutoutImage(await opaque('png', 4))).toBe(false)
  })

  it('фото без альфа-канала — нет', async () => {
    expect(await isCutoutImage(await opaque('jpeg', 3))).toBe(false)
    expect(await isCutoutImage(await opaque('webp', 3))).toBe(false)
  })

  it('пара прозрачных пикселей по краю — не «без фона»', async () => {
    // 99,9% непрозрачно: так выглядит фото с фоном, у которого редактор оставил
    // прозрачную кромку.
    const almostOpaque = await sharp({
      create: { width: 200, height: 200, channels: 4, background: '#7744cc' },
    })
      .composite([
        {
          input: await sharp({
            // dest-out вырезает фон там, где вставка непрозрачна.
            create: {
              width: 6,
              height: 6,
              channels: 4,
              background: { r: 0, g: 0, b: 0, alpha: 1 },
            },
          })
            .png()
            .toBuffer(),
          top: 0,
          left: 0,
          blend: 'dest-out',
        },
      ])
      .png()
      .toBuffer()
    expect(await isCutoutImage(almostOpaque)).toBe(false)
  })

  it('битый файл — null («не проверено»), без исключения', async () => {
    expect(await isCutoutImage(Buffer.from('not an image'))).toBeNull()
  })
})

describe('detectUploadTransparency', () => {
  // root/uploads — папка загрузок; рядом с ней лежат файлы, до которых url
  // добраться не должен: root/secret.png и соседняя root/uploads-evil/cut.png.
  let root: string
  let base: string
  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'transparency-'))
    base = path.join(root, 'uploads')
    await mkdir(path.join(base, '2026', '12'), { recursive: true })
    await mkdir(path.join(root, 'uploads-evil'), { recursive: true })
    await writeFile(path.join(base, '2026', '12', 'cut.png'), await cutoutPng())
    await writeFile(path.join(base, '2026', '12', 'bg.png'), await opaque('png'))
    await writeFile(path.join(base, '2026', '12', 'broken.png'), 'not an image')
    await writeFile(path.join(root, 'secret.png'), await cutoutPng())
    await writeFile(path.join(root, 'uploads-evil', 'cut.png'), await cutoutPng())
  })
  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('читает файл из /uploads по url фото', async () => {
    expect(await detectUploadTransparency('/uploads/2026/12/cut.png', base)).toBe(true)
    expect(await detectUploadTransparency('/uploads/2026/12/bg.png', base)).toBe(false)
  })

  it('url не из /uploads или файла нет — null (не проверено)', async () => {
    expect(await detectUploadTransparency('https://cdn.example.com/a.png', base)).toBeNull()
    expect(await detectUploadTransparency('/img/kits/a.webp', base)).toBeNull()
    expect(await detectUploadTransparency('/uploads/2026/12/missing.png', base)).toBeNull()
    expect(await detectUploadTransparency('/uploads/2026/12/broken.png', base)).toBeNull()
  })

  it('не выходит за папку uploads', async () => {
    // Без проверки пути все три вернули бы true: там лежат фото без фона.
    expect(await detectUploadTransparency('/uploads/../secret.png', base)).toBeNull()
    expect(await detectUploadTransparency('/uploads/%2e%2e/secret.png', base)).toBeNull()
    expect(await detectUploadTransparency('/uploads/../uploads-evil/cut.png', base)).toBeNull()
    expect(await detectUploadTransparency(`/uploads/${path.join(root, 'secret.png')}`, base)).toBe(
      null,
    )
  })
})
