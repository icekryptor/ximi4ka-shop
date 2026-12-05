import { describe, expect, it } from 'vitest'
import {
  averageEdgePatches,
  relativeLuminance,
  sampleEdgeColors,
  tileColorFromEdges,
} from './imageTileColor'

describe('tileColorFromEdges', () => {
  it('градиент слева направо между пробами, каналы округлены', () => {
    expect(tileColorFromEdges([179.4, 228, 253], [112, 169.6, 230]).background).toBe(
      'linear-gradient(90deg, rgb(179, 228, 253), rgb(112, 170, 230))',
    )
  })

  it('на светлом фоне (розовый, голубой) текст тёмный', () => {
    expect(tileColorFromEdges([252, 198, 218], [240, 180, 200]).dark).toBe(false)
    expect(tileColorFromEdges([196, 226, 247], [196, 226, 247]).dark).toBe(false)
  })

  it('на тёмном фоне текст белый', () => {
    expect(tileColorFromEdges([120, 40, 110], [130, 50, 120]).dark).toBe(true)
  })

  it('насыщенный оранжевый светлее, чем кажется: чернила читаются лучше белого', () => {
    expect(tileColorFromEdges([250, 157, 82], [243, 131, 31]).dark).toBe(false)
  })

  it('на «среднем» сиреневом фон подписи сдвигается ровно до AA', () => {
    const { background, dark } = tileColorFromEdges([206, 91, 168], [206, 91, 168])
    const [r, g, b] = background
      .match(/rgb\((\d+), (\d+), (\d+)\)/)!
      .slice(1)
      .map(Number)
    const l = relativeLuminance([r, g, b])
    const textL = dark ? 1 : 0.0215
    expect((Math.max(l, textL) + 0.05) / (Math.min(l, textL) + 0.05)).toBeGreaterThanOrEqual(4.5)
    // Сдвиг небольшой: подпись остаётся того же цвета, что и картинка.
    expect(Math.abs(r - 206) + Math.abs(g - 91) + Math.abs(b - 168)).toBeLessThan(90)
  })

  it('фон, на котором контраст уже есть, не трогает', () => {
    expect(tileColorFromEdges([196, 226, 247], [196, 226, 247]).background).toBe(
      'linear-gradient(90deg, rgb(196, 226, 247), rgb(196, 226, 247))',
    )
  })

  it('тон выбирается по худшему концу градиента', () => {
    // Светлый слева, тёмный справа: белый на светлом конце не читается вовсе,
    // поэтому чернила, хоть справа им и тяжелее.
    expect(tileColorFromEdges([250, 250, 250], [60, 30, 90]).dark).toBe(false)
  })
})

describe('relativeLuminance', () => {
  it('белый — 1, чёрный — 0', () => {
    expect(relativeLuminance([255, 255, 255])).toBeCloseTo(1)
    expect(relativeLuminance([0, 0, 0])).toBe(0)
  })
})

describe('averageEdgePatches', () => {
  // Картинка size×size: левая половина одного цвета, правая другого, белая
  // полоса у самого правого края (как светлый угол рендера) и прозрачный
  // угол слева внизу.
  function picture(size: number) {
    const data = new Uint8ClampedArray(size * size * 4)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4
        const color =
          x >= size - 1 ? [255, 255, 255] : x < size / 2 ? [200, 100, 170] : [210, 112, 180]
        data.set([...color, x === 0 && y > size * 0.8 ? 0 : 255], i)
      }
    }
    return data
  }

  it('берёт цвета проб у краёв, не захватывая самый край и прозрачные углы', () => {
    expect(averageEdgePatches(picture(32), 32)).toEqual({
      left: [200, 100, 170],
      right: [210, 112, 180],
    })
  })

  it('проба целиком прозрачная — null', () => {
    expect(averageEdgePatches(new Uint8ClampedArray(32 * 32 * 4), 32)).toBeNull()
  })
})

describe('sampleEdgeColors', () => {
  it('картинка ещё не загрузилась — null', () => {
    expect(sampleEdgeColors(document.createElement('img'))).toBeNull()
  })
})
