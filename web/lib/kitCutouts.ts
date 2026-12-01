// Фото наборов без фона для карточек каталога: коробка лежит прямо на цветной
// плитке карточки (схема набора), а не в белой рамке. Файлы — в public/img/kits,
// квадратные webp с прозрачностью. В галерее на странице товара остаются
// фотографии из админки. У товаров без такого фото карточка показывает обычное.
const KIT_CUTOUTS: Readonly<Record<string, string>> = {
  'himichka-30': '/img/kits/himichka-30.webp',
  elektrohimichka: '/img/kits/elektrohimichka.webp',
  'mini-himichka': '/img/kits/mini-himichka.webp',
  'bolshoi-nabor-dlya-oge': '/img/kits/bolshoi-nabor-dlya-oge.webp',
}

/** Путь к фото набора без фона или undefined, если такого фото нет. */
export function kitCutout(slug: string): string | undefined {
  return KIT_CUTOUTS[slug]
}
