import { DEFAULT_LOCALE, pickField, type Locale } from './i18n'

type HeadingSource = {
  name: string
  h1?: string | null
  translations?: Record<string, unknown> | null
}

function nonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/**
 * Полный заголовок товара — H1 страницы товара, AMP и Турбо, `name` в JSON-LD
 * и YML. В карточках каталога, корзине и заказах остаётся короткий `name`
 * («Химичка 3.0»), а сюда идёт h1 с ключом («Набор химика для опытов Химичка 3.0»).
 * Пустой h1 — тот же `name`.
 *
 * Для не-русской локали русский h1 не подставляем: без своего h1 в переводах
 * заголовком будет переведённое имя.
 */
export function productHeading(product: HeadingSource, locale: Locale = DEFAULT_LOCALE): string {
  const entity = { ...product, translations: product.translations ?? {} }
  const name = pickField<string>(entity, 'name', locale) ?? product.name
  if (locale !== DEFAULT_LOCALE) {
    const perLocale = entity.translations[locale]
    const own =
      perLocale && typeof perLocale === 'object'
        ? nonEmpty((perLocale as Record<string, unknown>).h1)
        : null
    return own ?? name
  }
  return nonEmpty(product.h1) ?? name
}
