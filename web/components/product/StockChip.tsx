import { activePreorder } from '@ximi4ka-shop/shared/types/restock'
import type { StockStatus } from '@ximi4ka-shop/shared'

interface Props {
  status: StockStatus
}

const CONFIG: Record<StockStatus, { label: string; dotClass: string }> = {
  in_stock: { label: 'В наличии', dotClass: 'bg-[var(--color-stock-success)]' },
  preorder: { label: 'Под заказ', dotClass: 'bg-[var(--color-stock-warning)]' },
  out_of_stock: { label: 'Нет в наличии', dotClass: 'bg-[var(--color-stock-danger)]' },
}

export function StockChip({ status }: Props) {
  // Пока действует предзаказ, «в наличии» обещало бы отправку сразу.
  const cfg =
    status === 'in_stock' && activePreorder()
      ? { ...CONFIG.preorder, label: 'Предзаказ' }
      : CONFIG[status]
  return (
    <span className="inline-flex items-center gap-2 px-3 py-1.5 border-[0.5px] border-[var(--color-lj-ink)] rounded-full font-lj-mono text-[0.6875rem] leading-[1.5] lowercase text-[var(--color-lj-ink)] bg-transparent">
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dotClass}`} />
      {cfg.label}
    </span>
  )
}
