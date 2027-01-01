import { PreorderBar } from '@/components/preorder/PreorderBar'
import { Header } from '@/components/Header'
import { PageAurora } from '@/components/ui/PageAurora'
import { SignedInHintScript } from '@/components/SignedInHintScript'
import { Footer } from '@/components/Footer'
import { CartDrawer } from '@/components/CartDrawer'
import { RouletteLauncher } from '@/components/roulette/RouletteLauncher'
import { AttributionTracker } from '@/components/AttributionTracker'
import { Snowfall } from '@/components/decor/Snowfall'
import { isNewYearDecorOn } from '@/lib/newYearDecor'
import { getPublicSettings } from '@/lib/api'
import { JsonLd } from '@/components/seo/JsonLd'
import { organizationJsonLd, websiteJsonLd } from '@/lib/jsonLd'
import { EMAIL, PHONE, SUPPORT_URL } from '@/lib/contacts'

// Public storefront chrome. All non-admin routes live under this group so
// they all get the same sticky Header + Footer + shared CartDrawer without
// polluting /admin/* routes with public nav.
//
// We fetch public settings here so the Header can render the optional promo
// bar. The endpoint is cached server-side; failures fall back to no promo.
export default async function PublicLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const settings = await getPublicSettings().catch(() => null)
  return (
    <>
      {/* Organization и WebSite — на каждой публичной странице (SEO-аудит). */}
      <JsonLd data={organizationJsonLd({ phone: PHONE, email: EMAIL, supportUrl: SUPPORT_URL })} />
      <JsonLd data={websiteJsonLd()} />
      {/* Статичный скрипт: до отрисовки шапки помечает html[data-signed-in] по cookie. */}
      <SignedInHintScript />
      <PageAurora />
      <PreorderBar />
      <Header
        headerPromoText={settings?.headerPromoText ?? null}
        coinsEnabled={settings?.coins != null}
      />
      <main className="flex-1">{children}</main>
      <Footer />
      <CartDrawer />
      {/* Новогодняя рулетка: значок 🎁 и окно; выключатель выключен — ничего. */}
      <RouletteLauncher enabled={settings?.rouletteEnabled === true} />
      <AttributionTracker />
      {/* Новогодний сезон (1 декабря — 14 января): снегопад поверх страницы. */}
      {isNewYearDecorOn() && <Snowfall />}
    </>
  )
}
