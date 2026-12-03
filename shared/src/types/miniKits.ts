// Четыре мини-комплекта новогодней рулетки и их состав (спека 2026-11-30, раздел 1).
// Модуль самодостаточен: shared собирает Turbopack, runtime-импортов соседей здесь нет.

export interface MiniKitComponent {
  slug: string
  /** Краткое имя для сборщика заказа. */
  name: string
}

export interface MiniKit {
  slug: string
  sku: string
  name: string
  priceRub: number
  /** null — состав в репозитории не записан («Три кислоты»), не выдумываем. */
  components: readonly MiniKitComponent[] | null
}

export const MINI_KITS: readonly MiniKit[] = [
  { slug: 'tri-kisloti', sku: 'HHH', name: 'Три кислоты', priceRub: 555, components: null },
  {
    slug: 'mini-nabor',
    sku: 'MINI26',
    name: 'Мини-набор',
    priceRub: 555,
    components: [
      { slug: 'nabor-dlya-elektroliza', name: 'Набор для электролиза' },
      { slug: 'hlorid-olova-ii', name: 'Хлорид олова (II)' },
      { slug: 'mednaya-provoloka', name: 'Медная проволока' },
      { slug: 'gidrosulfat-natriya', name: 'Гидросульфат натрия' },
    ],
  },
  {
    slug: 'ovr-nabor',
    sku: 'OVR26',
    name: 'ОВР-набор',
    priceRub: 666,
    components: [
      { slug: 'permanganat-kaliya', name: 'Перманганат калия' },
      { slug: 'dihromat-kaliya', name: 'Дихромат калия' },
      { slug: 'perekis-vodoroda', name: 'Перекись водорода' },
      { slug: 'iodid-kaliya', name: 'Иодид калия' },
      { slug: 'rastvor-iodata-kaliya', name: 'Раствор иодата калия' },
      { slug: 'tiosulfat-natriya', name: 'Тиосульфат натрия' },
    ],
  },
  {
    slug: 'cvetnye-reaktivy',
    sku: 'CVET26',
    name: 'Цветные реактивы',
    priceRub: 777,
    components: [
      { slug: 'sulfat-medi-ii', name: 'Сульфат меди (II)' },
      { slug: 'sulfat-zheleza-ii', name: 'Сульфат железа (II)' },
      { slug: 'dihromat-kaliya', name: 'Дихромат калия' },
      { slug: 'sulfat-kobalta', name: 'Сульфат кобальта' },
      { slug: 'nitrat-nikelya', name: 'Нитрат никеля' },
      { slug: 'gidroksid-natriya', name: 'Гидроксид натрия' },
    ],
  },
]

export const MINI_KIT_SLUGS: readonly string[] = MINI_KITS.map((k) => k.slug)

/** Комбо из реактивов внутри категории «Реактивы» — не реактив; рулетка исключает их из серого/зелёного пулов. */
export const REAGENT_COMBO_SLUGS: readonly string[] = MINI_KIT_SLUGS

export function miniKitBySku(sku: string | null | undefined): MiniKit | null {
  if (!sku) return null
  return MINI_KITS.find((k) => k.sku === sku) ?? null
}

/** Слаг комплекта → слаги состава; только комплекты с известным составом. */
export const MINI_KIT_COMPOSITIONS: Readonly<Record<string, readonly string[]>> =
  Object.fromEntries(
    MINI_KITS.filter((k) => k.components !== null).map((k) => [
      k.slug,
      k.components!.map((c) => c.slug),
    ]),
  )
