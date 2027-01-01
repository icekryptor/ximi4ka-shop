import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StockChip } from '@/components/product/StockChip'
import { PreorderBar } from './PreorderBar'
import { PreorderNote } from './PreorderNote'
import { PreorderOldPrice } from './PreorderOldPrice'

const DURING = new Date('2026-12-31T09:00:00Z')
const AFTER = new Date('2027-01-13T21:00:00Z')

beforeEach(() => {
  vi.stubEnv('PREORDER', '')
  vi.useFakeTimers({ toFake: ['Date'], now: DURING })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

function Everything() {
  return (
    <>
      <PreorderBar />
      <PreorderNote />
      <PreorderOldPrice priceRub={7992} compareAtPriceRub={8880} />
      <StockChip status="in_stock" />
    </>
  )
}

describe('предзаказ на витрине', () => {
  it('полоса, пояснение, обычная цена и чип', () => {
    render(<Everything />)
    expect(screen.getByTestId('preorder-bar')).toHaveTextContent(
      'Предзаказ со скидкой 10% на всё. Отправим заказы 14 января',
    )
    expect(screen.getByTestId('preorder-note')).toHaveTextContent('отправим 14 января')
    expect(screen.getByTestId('preorder-old-price')).toHaveTextContent('8 880−10%')
    expect(screen.queryByText('В наличии')).toBeNull()
  })

  it('с 14 января всё исчезает само', () => {
    vi.setSystemTime(AFTER)
    render(<Everything />)
    expect(screen.queryByTestId('preorder-bar')).toBeNull()
    expect(screen.queryByTestId('preorder-note')).toBeNull()
    expect(screen.queryByTestId('preorder-old-price')).toBeNull()
    expect(screen.getByText('В наличии')).toBeInTheDocument()
  })
})
