import { permanentRedirect } from 'next/navigation'

// Акция «Чёрная пятница» закончилась: старые внешние ссылки на /sale ведут в наборы.
export default function SalePage(): never {
  permanentRedirect('/categories/kits')
}
