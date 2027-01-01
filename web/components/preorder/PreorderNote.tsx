import { activePreorder, formatDayMonth } from '@ximi4ka-shop/shared/types/restock'

// Короткое пояснение про дату отправки — рядом с ценой, кнопкой заказа и там, где
// сайт обещает обычные сроки сборки. Вне предзаказа не рендерится.
export function PreorderNote({ className = '', now }: { className?: string; now?: Date }) {
  const preorder = activePreorder(now)
  if (!preorder) return null
  return (
    <p
      data-testid="preorder-note"
      className={`m-0 rounded-[var(--x-radius-sm,12px)] bg-[color-mix(in_oklch,var(--color-lj-brand)_12%,transparent)] px-4 py-3 font-lj-body text-[0.9375rem] leading-[1.4] text-[var(--color-lj-ink)] ${className}`}
    >
      <strong className="font-semibold">Предзаказ, скидка {preorder.percent}%.</strong> Оплата
      сейчас, отправим {formatDayMonth(preorder.shipOn)}.
    </p>
  )
}
