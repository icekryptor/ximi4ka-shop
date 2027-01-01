import Link from 'next/link'
import { activePreorder, formatDayMonth } from '@ximi4ka-shop/shared/types/restock'

// Полоса предзаказа над шапкой на всех публичных страницах: скидка и дата
// отправки. Дата проверяется на каждом запросе — в день отправки полоса пропадает.
export function PreorderBar({ now }: { now?: Date }) {
  const preorder = activePreorder(now)
  if (!preorder) return null
  return (
    <div
      role="region"
      aria-label="Предзаказ"
      data-testid="preorder-bar"
      className="bg-[var(--color-lj-brand-deep)] px-4 py-2.5 text-center font-lj-body text-[0.9375rem] leading-[1.35] text-white"
    >
      <Link href="/catalog" className="hover:underline underline-offset-4">
        <strong className="font-semibold">Предзаказ со скидкой {preorder.percent}% на всё.</strong>{' '}
        <span className="whitespace-nowrap">Отправим заказы {formatDayMonth(preorder.shipOn)}</span>
      </Link>
    </div>
  )
}
