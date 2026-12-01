// Собирает картинки комбо из фото наборов без фона (web/public/img/kits): коробки
// внахлёст, под каждой мягкая тень. Запуск из корня: node tools/kit-cutouts/compose-combos.cjs
// Перезапускать, если заменили фото набора или поменяли состав комбо (web/lib/kitCombos.ts).
const path = require('node:path')
const sharp = require('sharp')

const dir = path.join(__dirname, '..', '..', 'web', 'public', 'img', 'kits') + path.sep
const K = {
  h: 'himichka-30',
  e: 'elektrohimichka',
  m: 'mini-himichka',
  o: 'bolshoi-nabor-dlya-oge',
}
const SIZE = 1000
// Слои от дальнего к ближнему: [набор, ширина, слева, сверху].
const COMBOS = {
  'himichka-i-elektrohimichka': [
    ['e', 680, 320, 30],
    ['h', 740, 0, 280],
  ],
  'vse-tri-nabora': [
    ['e', 620, 380, 0],
    ['h', 680, 0, 170],
    ['m', 420, 540, 540],
  ],
  'himichka-elektro-oge': [
    ['e', 620, 380, 0],
    ['h', 680, 0, 170],
    ['o', 470, 510, 500],
  ],
  'vse-chetyre-nabora': [
    ['e', 580, 420, 0],
    ['h', 620, 0, 110],
    ['m', 370, 90, 600],
    ['o', 450, 520, 520],
  ],
}
async function layer(key, width) {
  const img = await sharp(dir + K[key] + '.webp')
    .resize({ width })
    .png()
    .toBuffer()
  const alpha = await sharp(img).extractChannel('alpha').toBuffer()
  const pad = 40
  const shadow = await sharp({
    create: { width, height: width, channels: 3, background: { r: 30, g: 15, b: 60 } },
  })
    .joinChannel(alpha)
    .extend({
      top: pad,
      bottom: pad,
      left: pad,
      right: pad,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .blur(14)
    .ensureAlpha(0.32)
    .png()
    .toBuffer()
  return { img, shadow, pad }
}
;(async () => {
  for (const [slug, layers] of Object.entries(COMBOS)) {
    const parts = []
    for (const [key, width, left, top] of layers) {
      const l = await layer(key, width)
      parts.push({ input: l.shadow, left: left - l.pad + 6, top: top - l.pad + 22 })
      parts.push({ input: l.img, left, top })
    }
    const big = await sharp({
      create: {
        width: SIZE + 200,
        height: SIZE + 200,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite(parts.map((p) => ({ ...p, left: p.left + 100, top: p.top + 100 })))
      .png()
      .toBuffer()
    const t = await sharp(big).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true })
    const side = Math.round(Math.max(t.info.width, t.info.height) * 1.04)
    const px = Math.floor((side - t.info.width) / 2),
      py = Math.floor((side - t.info.height) / 2)
    const square = await sharp(t.data)
      .extend({
        top: py,
        bottom: side - t.info.height - py,
        left: px,
        right: side - t.info.width - px,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toBuffer()
    const r = await sharp(square)
      .resize({ width: 912, height: 912 })
      .webp({ quality: 86, alphaQuality: 90 })
      .toFile(dir + slug + '.webp')
    console.log(slug, r.width + 'x' + r.height, Math.round(r.size / 1024) + 'KB')
  }
})()
