import Link from 'next/link'
import { HeaderLogo } from './HeaderLogo'
import { MoleculeMotifLJ } from '@/components/decor/MoleculeMotif.lj'
import { ElementOfDayCell } from './ElementOfDayCell'
import { EMAIL, PHONE, PHONE_DISPLAY, SUPPORT_HANDLE, SUPPORT_URL } from '@/lib/contacts'

// Элемент колофона: обычный текст, внутренняя ссылка или внешняя (external:
// t.me, tel:, mailto: — обычный <a>, Telegram — в новой вкладке).
type ColophonItem = string | { label: string; href: string; external?: 'tab' | 'same' }

const ROW_OT: ColophonItem[] = ['Химичка', 'с 2023', 'Москва', '161 опыт', '⌀ 4.9/5']
const ROW_SVYAZ: ColophonItem[] = [
  { label: `поддержка в telegram ${SUPPORT_HANDLE}`, href: SUPPORT_URL, external: 'tab' },
  { label: PHONE_DISPLAY, href: `tel:${PHONE}`, external: 'same' },
  { label: EMAIL, href: `mailto:${EMAIL}`, external: 'same' },
]
const ROW_STRANITSY: ColophonItem[] = [
  'каталог',
  { label: 'оптом', href: '/opt' },
  'о нас',
  { label: 'доставка', href: '/delivery' },
  { label: 'как проходит заказ', href: '/order-process' },
  { label: 'оплата', href: '/payment' },
  { label: 'оплата в сплит', href: '/split' },
  { label: 'возврат', href: '/return' },
  { label: 'отследить заказ', href: '/orders/track' },
  { label: 'оферта', href: '/oferta' },
  { label: 'политика конфиденциальности', href: '/policy' },
  { label: 'сертификаты', href: '/cert' },
]

const LINK_CLASS =
  'inline-flex min-h-6 items-center hover:text-[var(--color-lj-brand-deep)] underline-offset-4 hover:underline'

interface ColophonRowProps {
  label: string
  items: ColophonItem[]
  className?: string
}

function ColophonRow({ label, items, className = '' }: ColophonRowProps) {
  return (
    <div className={`grid grid-cols-[5rem_1fr] gap-6 items-baseline ${className}`}>
      <span className="font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.08em] text-[var(--color-lj-brand-deep)]">
        {label}
      </span>
      <div className="flex flex-wrap gap-x-3 gap-y-1 font-lj-mono text-[length:var(--text-lj-mono-sm)] tracking-[0.04em] text-[var(--color-lj-ink)] opacity-80">
        {items.map((item, i) => {
          const label = typeof item === 'string' ? item : item.label
          return (
            <span key={`${label}-${i}`} className="inline-flex items-center gap-3">
              {typeof item === 'string' ? (
                item
              ) : item.external ? (
                <a
                  href={item.href}
                  {...(item.external === 'tab'
                    ? { target: '_blank', rel: 'noopener noreferrer' }
                    : {})}
                  className={LINK_CLASS}
                >
                  {item.label}
                </a>
              ) : (
                <Link href={item.href} className={LINK_CLASS}>
                  {item.label}
                </Link>
              )}
              {i < items.length - 1 && <span className="text-[var(--color-lj-brand)]">·</span>}
            </span>
          )
        })}
      </div>
    </div>
  )
}

export function Footer() {
  return (
    <footer className="relative bg-[var(--color-lj-cream)] border-t border-[var(--color-lj-rule)] px-6 py-16 overflow-hidden">
      <MoleculeMotifLJ
        variant="methane"
        className="absolute right-8 bottom-8 w-12 h-12 text-[var(--color-lj-ink)] opacity-40"
      />

      <div className="max-w-[var(--max-lj-content)] mx-auto relative z-[2]">
        <ColophonRow label="ОТ" items={ROW_OT} className="mb-8" />
        <ColophonRow label="СВЯЗЬ" items={ROW_SVYAZ} className="mb-8" />
        <ColophonRow label="СТРАНИЦЫ" items={ROW_STRANITSY} className="mb-16" />

        <div className="border-t border-[var(--color-lj-rule)] pt-12 flex items-end justify-between gap-8 flex-wrap">
          <HeaderLogo size={4} className="text-[var(--color-lj-ink)]" />
          <div className="flex items-end gap-6">
            {/* v3.5-пасхалка: элемент дня из таблицы Менделеева */}
            <ElementOfDayCell />
            <span className="font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.06em] opacity-70">
              © 2023–2026 · все права защищены
            </span>
          </div>
        </div>
      </div>
    </footer>
  )
}
