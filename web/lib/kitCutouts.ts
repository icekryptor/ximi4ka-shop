// Фото наборов без фона для карточек каталога: коробка лежит прямо на цветной
// плитке карточки (схема набора), а не в белой рамке. Файлы — в public/img/kits,
// квадратные webp с прозрачностью. В галерее на странице товара остаются
// фотографии из админки. У товаров без такого фото карточка показывает обычное.
// Это запасной вариант: если первое фото в админке само без фона
// (ProductImage.transparent), карточка берёт его — замена фото в админке
// видна в каталоге без правки кода.
const KIT_CUTOUTS: Readonly<Record<string, string>> = {
  'himichka-30': '/img/kits/himichka-30.webp',
  elektrohimichka: '/img/kits/elektrohimichka.webp',
  'mini-himichka': '/img/kits/mini-himichka.webp',
  'bolshoi-nabor-dlya-oge': '/img/kits/bolshoi-nabor-dlya-oge.webp',
  // Комбо: композиции из тех же коробок, собраны скриптом tools/kit-cutouts/compose-combos.cjs.
  'himichka-i-elektrohimichka': '/img/kits/himichka-i-elektrohimichka.webp',
  'vse-tri-nabora': '/img/kits/vse-tri-nabora.webp',
  'himichka-elektro-oge': '/img/kits/himichka-elektro-oge.webp',
  'vse-chetyre-nabora': '/img/kits/vse-chetyre-nabora.webp',
  // На проде «Все четыре набора» заведён под слагом all-4-kits.
  'all-4-kits': '/img/kits/vse-chetyre-nabora.webp',
}

/** Путь к фото набора без фона или undefined, если такого фото нет. */
export function kitCutout(slug: string): string | undefined {
  return KIT_CUTOUTS[slug]
}
