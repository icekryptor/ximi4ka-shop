'use client'

import { useRef, useState } from 'react'
import { MAX_PAYMENT_SURCHARGE_PERCENT } from '@ximi4ka-shop/shared/types/payment'
import {
  ApiError,
  adminUpdateSettings,
  type AdminSettingsPatch,
  type SiteSettings,
  type Testimonial,
  type TrustStripItem,
} from '@/lib/adminApi'
import { SaveBar, useSaveShortcut } from './SaveBar'

// Hard caps mirror the zod schema in api/src/routes/admin/settings.ts so the
// admin form can pre-emptively hide the "+" buttons when they'd be rejected.
const TRUST_STRIP_MAX = 8
const TESTIMONIALS_MAX = 20

interface Props {
  initial: SiteSettings
}

// Convert "" -> null before sending so empty form fields clear the column
// instead of storing the empty string. Keeps a later admin revisiting the
// form from seeing "" (which looks disabled) when they mean "unset".
function nullifyBlank(value: string): string | null {
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

// Client-side URL sanity check so the admin sees an error inline before the
// request round-trip. The server does the authoritative check via zod.
function isValidUrlOrEmpty(value: string): boolean {
  if (value.trim() === '') return true
  try {
    new URL(value.trim())
    return true
  } catch {
    return false
  }
}

// Та же проверка, что isYandexHttpsUrlOrEmpty в api: пусто или https на yandex.ru / *.yandex.ru.
function isYandexHttpsUrlOrEmpty(value: string): boolean {
  if (value === '') return true
  try {
    const url = new URL(value)
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'yandex.ru' || url.hostname.endsWith('.yandex.ru'))
    )
  } catch {
    return false
  }
}

export function SettingsForm({ initial }: Props) {
  const [metrikaId, setMetrikaId] = useState(initial.metrikaId ?? '')
  const [ga4Id, setGa4Id] = useState(initial.ga4Id ?? '')
  const [robotsTxt, setRobotsTxt] = useState(initial.robotsTxt)
  const [llmsTxt, setLlmsTxt] = useState(initial.llmsTxt)
  const [yandexWebmasterVerification, setYandexWebmasterVerification] = useState(
    initial.yandexWebmasterVerification ?? '',
  )
  const [googleSiteVerification, setGoogleSiteVerification] = useState(
    initial.googleSiteVerification ?? '',
  )
  const [ymlShopName, setYmlShopName] = useState(initial.ymlShopName ?? '')
  const [ymlCompany, setYmlCompany] = useState(initial.ymlCompany ?? '')
  const [ymlUrl, setYmlUrl] = useState(initial.ymlUrl ?? '')
  const [ymlCurrency, setYmlCurrency] = useState<'RUB' | 'RUR'>(initial.ymlCurrency)
  const [ymlDeliveryNote, setYmlDeliveryNote] = useState(initial.ymlDeliveryNote ?? '')
  // Preview state — drives the "Проверить YML" panel. Kept local to the form
  // since it's ephemeral: closing the page discards it, matching the rest of
  // the admin's one-shot validation affordances (e.g. redirects CSV import).
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewReport, setPreviewReport] = useState<{
    ok: boolean
    offersCount: number
    issues: string[]
    snippet: string
  } | null>(null)
  const [yandexPayEnabled, setYandexPayEnabled] = useState(initial.yandexPayEnabled)
  const [yandexPayMode, setYandexPayMode] = useState<'sandbox' | 'production'>(
    initial.yandexPayMode,
  )
  const [cloudpaymentsEnabled, setCloudpaymentsEnabled] = useState(initial.cloudpaymentsEnabled)
  const [cloudpaymentsMode, setCloudpaymentsMode] = useState<'test' | 'live'>(
    initial.cloudpaymentsMode,
  )
  // Строка, а не число: пустое поле и «2.5» должны дойти до проверки при сохранении.
  const [cloudpaymentsSurchargePercent, setCloudpaymentsSurchargePercent] = useState(
    String(initial.cloudpaymentsSurchargePercent),
  )
  const [rouletteEnabled, setRouletteEnabled] = useState(initial.rouletteEnabled ?? false)
  const [coinsEnabled, setCoinsEnabled] = useState(initial.coinsEnabled ?? false)
  const [coinsCashbackPercent, setCoinsCashbackPercent] = useState(
    String(initial.coinsCashbackPercent ?? 10),
  )
  const [reviewBonusEnabled, setReviewBonusEnabled] = useState(initial.reviewBonusEnabled ?? false)
  const [reviewBonusYandexUrl, setReviewBonusYandexUrl] = useState(
    initial.reviewBonusYandexUrl ?? '',
  )
  // Marketing fields. headerPromoText is a single nullable text blob; the
  // two list editors keep their state as plain arrays of objects, with
  // helpers below to add / update / remove rows.
  const [headerPromoText, setHeaderPromoText] = useState(initial.headerPromoText ?? '')
  const [trustStripItems, setTrustStripItems] = useState<TrustStripItem[]>(
    initial.trustStripItems ?? [],
  )
  const [testimonials, setTestimonials] = useState<Testimonial[]>(initial.testimonials ?? [])

  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [apiError, setApiError] = useState<ApiError | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    setApiError(null)
    setSavedAt(null)

    if (!isValidUrlOrEmpty(ymlUrl)) {
      setFormError('URL для YML должен быть корректным (https://...).')
      return
    }

    // Та же граница, что у zod-схемы в api/src/routes/admin/settings.ts: целое 0…15.
    if (
      !/^\d{1,2}$/.test(cloudpaymentsSurchargePercent) ||
      Number(cloudpaymentsSurchargePercent) > MAX_PAYMENT_SURCHARGE_PERCENT
    ) {
      setFormError(
        `Надбавка за способ оплаты — целое число от 0 до ${MAX_PAYMENT_SURCHARGE_PERCENT}.`,
      )
      return
    }

    // Та же граница, что у zod-схемы: целое 0…50.
    if (!/^\d{1,2}$/.test(coinsCashbackPercent) || Number(coinsCashbackPercent) > 50) {
      setFormError('Кэшбек — целое число процентов от 0 до 50.')
      return
    }

    if (!isYandexHttpsUrlOrEmpty(reviewBonusYandexUrl.trim())) {
      setFormError(
        'Ссылка на отзывы — https-адрес на yandex.ru (например, https://yandex.ru/maps/...).',
      )
      return
    }

    const patch: AdminSettingsPatch = {
      metrikaId: nullifyBlank(metrikaId),
      ga4Id: nullifyBlank(ga4Id),
      robotsTxt,
      llmsTxt,
      yandexWebmasterVerification: nullifyBlank(yandexWebmasterVerification),
      googleSiteVerification: nullifyBlank(googleSiteVerification),
      ymlShopName: nullifyBlank(ymlShopName),
      ymlCompany: nullifyBlank(ymlCompany),
      ymlUrl: nullifyBlank(ymlUrl),
      ymlCurrency,
      ymlDeliveryNote: nullifyBlank(ymlDeliveryNote),
      yandexPayEnabled,
      yandexPayMode,
      cloudpaymentsEnabled,
      cloudpaymentsMode,
      cloudpaymentsSurchargePercent: Number(cloudpaymentsSurchargePercent),
      coinsEnabled,
      rouletteEnabled,
      coinsCashbackPercent: Number(coinsCashbackPercent),
      reviewBonusEnabled,
      reviewBonusYandexUrl: reviewBonusYandexUrl.trim(),
      headerPromoText: nullifyBlank(headerPromoText),
      trustStripItems,
      testimonials,
    }

    setSubmitting(true)
    try {
      await adminUpdateSettings(patch)
      setSavedAt(Date.now())
    } catch (err) {
      if (err instanceof ApiError) setApiError(err)
      else setApiError(new ApiError(500, 'network_error', 'Ошибка сети'))
    } finally {
      setSubmitting(false)
    }
  }

  const formRef = useRef<HTMLFormElement>(null)
  useSaveShortcut(formRef, submitting)

  return (
    <form ref={formRef} onSubmit={handleSubmit} aria-label="Настройки сайта" className="space-y-6">
      <Section title="Аналитика">
        <Field label="Яндекс.Метрика (ID счётчика)" htmlFor="metrika-id">
          <input
            id="metrika-id"
            value={metrikaId}
            onChange={(e) => setMetrikaId(e.target.value)}
            placeholder="12345678"
            className="input"
          />
          <p className="mt-1 text-xs text-brand-text-secondary">
            Числовой идентификатор из интерфейса Метрики. Оставьте пустым, чтобы отключить.
          </p>
        </Field>
        <Field label="Google Analytics 4 (Measurement ID)" htmlFor="ga4-id">
          <input
            id="ga4-id"
            value={ga4Id}
            onChange={(e) => setGa4Id(e.target.value)}
            placeholder="G-XXXXXXXXXX"
            className="input"
          />
        </Field>
      </Section>

      <Section title="SEO">
        <Field label="robots.txt" htmlFor="robots-txt">
          <textarea
            id="robots-txt"
            value={robotsTxt}
            onChange={(e) => setRobotsTxt(e.target.value)}
            rows={6}
            className="input font-mono text-xs"
          />
          <p className="mt-1 text-xs text-brand-text-secondary">
            Публикуется по адресу <code>/robots.txt</code>.
          </p>
        </Field>
        <Field label="llms.txt" htmlFor="llms-txt">
          <textarea
            id="llms-txt"
            value={llmsTxt}
            onChange={(e) => setLlmsTxt(e.target.value)}
            rows={8}
            className="input font-mono text-xs"
          />
          <p className="mt-1 text-xs text-brand-text-secondary">
            Публикуется по адресу <code>/llms.txt</code>.
          </p>
        </Field>
        <Field label="Яндекс.Вебмастер — код подтверждения" htmlFor="yandex-webmaster">
          <input
            id="yandex-webmaster"
            value={yandexWebmasterVerification}
            onChange={(e) => setYandexWebmasterVerification(e.target.value)}
            className="input"
          />
        </Field>
        <Field label="Google Search Console — код подтверждения" htmlFor="google-site-verification">
          <input
            id="google-site-verification"
            value={googleSiteVerification}
            onChange={(e) => setGoogleSiteVerification(e.target.value)}
            className="input"
          />
        </Field>
      </Section>

      <Section title="YML-фид">
        <Field label="Название магазина" htmlFor="yml-shop-name">
          <input
            id="yml-shop-name"
            value={ymlShopName}
            onChange={(e) => setYmlShopName(e.target.value)}
            className="input"
          />
        </Field>
        <Field label="Юр. лицо" htmlFor="yml-company">
          <input
            id="yml-company"
            value={ymlCompany}
            onChange={(e) => setYmlCompany(e.target.value)}
            className="input"
          />
        </Field>
        <Field label="URL магазина" htmlFor="yml-url">
          <input
            id="yml-url"
            type="url"
            value={ymlUrl}
            onChange={(e) => setYmlUrl(e.target.value)}
            placeholder="https://ximi4ka.ru"
            className="input"
          />
        </Field>
        <Field label="Валюта" htmlFor="yml-currency">
          <select
            id="yml-currency"
            value={ymlCurrency}
            onChange={(e) => setYmlCurrency(e.target.value as 'RUB' | 'RUR')}
            className="input"
          >
            <option value="RUB">RUB — ISO 4217</option>
            <option value="RUR">RUR — устаревший код</option>
          </select>
          <p className="mt-1 text-xs text-brand-text-secondary">
            Код валюты в YML. Большинство площадок принимают обе формы, RUB — современный ISO 4217.
          </p>
        </Field>
        <Field label="Примечание о доставке" htmlFor="yml-delivery-note">
          <textarea
            id="yml-delivery-note"
            value={ymlDeliveryNote}
            onChange={(e) => setYmlDeliveryNote(e.target.value)}
            rows={3}
            className="input"
            placeholder="Доставка по России — 3-7 дней"
          />
        </Field>
        <div className="pt-2 border-t border-brand-border">
          <button
            type="button"
            onClick={async () => {
              setPreviewLoading(true)
              setPreviewError(null)
              setPreviewReport(null)
              try {
                const { adminPreviewYml } = await import('@/lib/adminApi')
                const { validateYmlPreview } = await import('@/lib/ymlPreview')
                const xml = await adminPreviewYml()
                setPreviewReport(validateYmlPreview(xml))
              } catch (err) {
                if (err instanceof ApiError) setPreviewError(err.message)
                else setPreviewError('Не удалось получить YML-фид')
              } finally {
                setPreviewLoading(false)
              }
            }}
            disabled={previewLoading}
            className="px-4 py-2 rounded-full border border-brand text-brand text-sm font-medium disabled:opacity-50"
          >
            {previewLoading ? 'Проверка...' : 'Проверить YML'}
          </button>
          {previewError && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {previewError}
            </p>
          )}
          {previewReport && (
            <div
              role="status"
              data-testid="yml-preview-report"
              className="mt-3 p-3 rounded-xl border border-brand-border bg-brand-bg-muted text-sm space-y-2"
            >
              <p className={previewReport.ok ? 'text-green-700' : 'text-red-700'}>
                {previewReport.ok
                  ? `OK — ${previewReport.offersCount} предложений`
                  : `Найдены проблемы (${previewReport.issues.length})`}
              </p>
              {previewReport.issues.length > 0 && (
                <ul className="list-disc pl-5 text-red-700 text-xs">
                  {previewReport.issues.map((msg, i) => (
                    <li key={i}>{msg}</li>
                  ))}
                </ul>
              )}
              <details className="text-xs">
                <summary className="cursor-pointer text-brand-text-secondary">
                  Первые 20 предложений (сокращённо)
                </summary>
                <pre className="mt-2 overflow-x-auto whitespace-pre-wrap font-mono text-[11px] text-brand-text-secondary">
                  {previewReport.snippet}
                </pre>
              </details>
            </div>
          )}
        </div>
      </Section>

      <Section title="Яндекс.Pay">
        <div className="flex items-center gap-3">
          <input
            id="yandex-pay-enabled"
            type="checkbox"
            checked={yandexPayEnabled}
            onChange={(e) => setYandexPayEnabled(e.target.checked)}
          />
          <label htmlFor="yandex-pay-enabled" className="text-sm text-brand-text">
            Включить Яндекс.Pay в оформлении заказа
          </label>
        </div>
        <Field label="Режим" htmlFor="yandex-pay-mode">
          <select
            id="yandex-pay-mode"
            value={yandexPayMode}
            onChange={(e) => setYandexPayMode(e.target.value as 'sandbox' | 'production')}
            className="input"
          >
            <option value="sandbox">Sandbox (тестовый)</option>
            <option value="production">Production</option>
          </select>
          <p className="mt-1 text-xs text-brand-text-secondary">
            Учётные данные платёжной системы хранятся в переменных окружения, а не в базе.
          </p>
        </Field>
      </Section>

      <Section title="CloudPayments">
        <p className="text-xs text-brand-text-secondary">
          Оплата картами Visa / Mastercard банков Беларуси, Казахстана, Армении и Киргизии — только
          при доставке в эти страны. Ключи — в app.env на сервере. Боевой режим — только после
          подключения иностранных карт и решения по чеку (deploy/README.md).
        </p>
        <div className="flex items-center gap-3">
          <input
            id="cloudpayments-enabled"
            type="checkbox"
            checked={cloudpaymentsEnabled}
            onChange={(e) => setCloudpaymentsEnabled(e.target.checked)}
          />
          <label htmlFor="cloudpayments-enabled" className="text-sm text-brand-text">
            Включить CloudPayments на чекауте (только доставка в ЕАЭС)
          </label>
        </div>
        <Field label="Режим CloudPayments" htmlFor="cloudpayments-mode">
          <select
            id="cloudpayments-mode"
            value={cloudpaymentsMode}
            onChange={(e) => setCloudpaymentsMode(e.target.value as 'test' | 'live')}
            className="input"
          >
            <option value="test">Тест (на сайте не виден)</option>
            <option value="live">Боевой</option>
          </select>
        </Field>
        <Field label="Надбавка за способ оплаты, %" htmlFor="cloudpayments-surcharge">
          <input
            id="cloudpayments-surcharge"
            type="number"
            min={0}
            max={MAX_PAYMENT_SURCHARGE_PERCENT}
            step={1}
            onWheel={(e) => e.currentTarget.blur()}
            value={cloudpaymentsSurchargePercent}
            onChange={(e) => setCloudpaymentsSurchargePercent(e.target.value)}
            className="input w-24"
          />
          <p className="mt-1 text-xs text-brand-text-secondary">
            0 — без надбавки. Ненулевой процент — только после ответа юриста.
          </p>
        </Field>
      </Section>

      <Section title="Химикоины">
        <p className="text-xs text-brand-text-secondary">
          Кэшбек начисляется после получения заказа. Уже обещанный кэшбек выполняется, даже если
          программу выключить.
        </p>
        <div className="flex items-center gap-3">
          <input
            id="coins-enabled"
            type="checkbox"
            checked={coinsEnabled}
            onChange={(e) => setCoinsEnabled(e.target.checked)}
          />
          <label htmlFor="coins-enabled" className="text-sm text-brand-text">
            Химикоины включены
          </label>
        </div>
        <Field label="Кэшбек, %" htmlFor="coins-cashback-percent">
          <input
            id="coins-cashback-percent"
            type="number"
            min={0}
            max={50}
            step={1}
            onWheel={(e) => e.currentTarget.blur()}
            value={coinsCashbackPercent}
            onChange={(e) => setCoinsCashbackPercent(e.target.value)}
            className="input w-24"
          />
          <p className="mt-1 text-xs text-brand-text-secondary">
            От суммы товаров, целое число от 0 до 50.
          </p>
        </Field>
        <div className="flex items-center gap-3">
          <input
            id="review-bonus-enabled"
            type="checkbox"
            checked={reviewBonusEnabled}
            onChange={(e) => setReviewBonusEnabled(e.target.checked)}
          />
          <label htmlFor="review-bonus-enabled" className="text-sm text-brand-text">
            Бонус за отзыв в Яндексе (500 химикоинов)
          </label>
        </div>
        <Field label="Ссылка на отзывы в Яндексе" htmlFor="review-bonus-url">
          <input
            id="review-bonus-url"
            type="text"
            inputMode="url"
            value={reviewBonusYandexUrl}
            onChange={(e) => setReviewBonusYandexUrl(e.target.value)}
            placeholder="https://yandex.ru/maps/org/.../reviews"
            className="input"
          />
          <p className="mt-1 text-xs text-brand-text-secondary">
            Куда покупатель идёт оставить отзыв. Только https на yandex.ru.
          </p>
        </Field>
      </Section>

      <Section title="Новогодняя рулетка">
        <p className="text-xs text-brand-text-secondary">
          Окно рулетки для всех посетителей витрины. Выключение прячет окно и запрещает новые спины;
          выпавшие призы можно забрать 7 дней.
        </p>
        <div className="flex items-center gap-3">
          <input
            id="roulette-enabled"
            type="checkbox"
            checked={rouletteEnabled}
            onChange={(e) => setRouletteEnabled(e.target.checked)}
          />
          <label htmlFor="roulette-enabled" className="text-sm text-brand-text">
            Новогодняя рулетка
          </label>
        </div>
      </Section>

      <Section title="Маркетинг">
        <Field
          label="Текст промо-полосы в шапке (оставьте пустым, чтобы скрыть)"
          htmlFor="header-promo-text"
        >
          <textarea
            id="header-promo-text"
            value={headerPromoText}
            onChange={(e) => setHeaderPromoText(e.target.value)}
            rows={2}
            className="input"
            placeholder="Бесплатная доставка от 3000 ₽"
          />
        </Field>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-brand-text">Доверие в шапке</h3>
          {trustStripItems.length === 0 ? (
            <p className="text-xs text-brand-text-secondary">
              Список пуст — добавьте первый элемент.
            </p>
          ) : (
            <ul className="space-y-2" data-testid="trust-strip-list">
              {trustStripItems.map((item, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2"
                  data-testid={`trust-strip-row-${idx}`}
                >
                  <input
                    aria-label={`Иконка ${idx + 1}`}
                    value={item.icon}
                    onChange={(e) => {
                      const next = [...trustStripItems]
                      next[idx] = { ...next[idx], icon: e.target.value }
                      setTrustStripItems(next)
                    }}
                    placeholder="🚚"
                    maxLength={64}
                    className="input w-20"
                  />
                  <input
                    aria-label={`Подпись ${idx + 1}`}
                    value={item.label}
                    onChange={(e) => {
                      const next = [...trustStripItems]
                      next[idx] = { ...next[idx], label: e.target.value }
                      setTrustStripItems(next)
                    }}
                    placeholder="Доставка по России"
                    maxLength={255}
                    className="input flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => setTrustStripItems(trustStripItems.filter((_, i) => i !== idx))}
                    className="px-3 py-2 rounded-full border border-brand-border text-sm text-brand-text-secondary"
                  >
                    Удалить
                  </button>
                </li>
              ))}
            </ul>
          )}
          {trustStripItems.length < TRUST_STRIP_MAX && (
            <button
              type="button"
              onClick={() => setTrustStripItems([...trustStripItems, { icon: '', label: '' }])}
              className="px-3 py-2 rounded-full border border-brand text-brand text-sm"
            >
              + Добавить
            </button>
          )}
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-brand-text">Отзывы</h3>
          {testimonials.length === 0 ? (
            <p className="text-xs text-brand-text-secondary">
              Список пуст — добавьте первый отзыв.
            </p>
          ) : (
            <ul className="space-y-3" data-testid="testimonials-list">
              {testimonials.map((t, idx) => (
                <li
                  key={idx}
                  className="rounded-xl border border-brand-border p-3 space-y-2"
                  data-testid={`testimonial-row-${idx}`}
                >
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-medium text-brand-text">{`Отзыв ${idx + 1}`}</h4>
                    <button
                      type="button"
                      onClick={() => setTestimonials(testimonials.filter((_, i) => i !== idx))}
                      className="px-3 py-1 rounded-full border border-brand-border text-xs text-brand-text-secondary"
                    >
                      Удалить
                    </button>
                  </div>
                  <textarea
                    aria-label={`Цитата ${idx + 1}`}
                    value={t.quote}
                    onChange={(e) => {
                      const next = [...testimonials]
                      next[idx] = { ...next[idx], quote: e.target.value }
                      setTestimonials(next)
                    }}
                    rows={3}
                    maxLength={2000}
                    className="input w-full"
                  />
                  <input
                    aria-label={`Автор ${idx + 1}`}
                    value={t.author}
                    onChange={(e) => {
                      const next = [...testimonials]
                      next[idx] = { ...next[idx], author: e.target.value }
                      setTestimonials(next)
                    }}
                    placeholder="Анна"
                    maxLength={255}
                    className="input w-full"
                  />
                  <input
                    aria-label={`Город ${idx + 1}`}
                    value={t.location}
                    onChange={(e) => {
                      const next = [...testimonials]
                      next[idx] = { ...next[idx], location: e.target.value }
                      setTestimonials(next)
                    }}
                    placeholder="Москва"
                    maxLength={255}
                    className="input w-full"
                  />
                  <input
                    aria-label={`Рейтинг ${idx + 1}`}
                    type="number"
                    min={1}
                    max={5}
                    onWheel={(e) => e.currentTarget.blur()}
                    value={t.rating ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value
                      const next = [...testimonials]
                      // Empty input clears the optional rating; otherwise
                      // coerce to int and clamp via the schema on the server.
                      if (raw === '') {
                        const copy = { ...next[idx] }
                        delete copy.rating
                        next[idx] = copy
                      } else {
                        next[idx] = { ...next[idx], rating: Number(raw) }
                      }
                      setTestimonials(next)
                    }}
                    placeholder="5"
                    className="input w-24"
                  />
                </li>
              ))}
            </ul>
          )}
          {testimonials.length < TESTIMONIALS_MAX && (
            <button
              type="button"
              onClick={() =>
                setTestimonials([...testimonials, { quote: '', author: '', location: '' }])
              }
              className="px-3 py-2 rounded-full border border-brand text-brand text-sm"
            >
              + Добавить
            </button>
          )}
        </div>
      </Section>

      <SaveBar
        submitting={submitting}
        label={'Сохранить'}
        savedAt={savedAt}
        error={formError ?? apiError?.message ?? null}
      />
    </form>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-white rounded-2xl border border-brand-border p-6 space-y-4">
      <h2 className="text-lg font-semibold text-brand-text">{title}</h2>
      {children}
    </section>
  )
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string
  htmlFor: string
  children: React.ReactNode
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="block text-sm font-medium text-brand-text-secondary mb-1">
        {label}
      </label>
      {children}
    </div>
  )
}
