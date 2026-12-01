import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Tilt } from './Tilt'

function setup() {
  render(
    <Tilt>
      <span>фото</span>
    </Tilt>,
  )
  const el = screen.getByText('фото').parentElement as HTMLElement
  el.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 }) as DOMRect
  return el
}

// jsdom не переносит pointerType из параметров события — задаём его явно.
function move(el: HTMLElement, pointerType: string) {
  const event = new MouseEvent('pointermove', { bubbles: true, clientX: 200, clientY: 0 })
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  fireEvent(el, event)
}

describe('<Tilt>', () => {
  it('наклоняет блок к указателю мыши', () => {
    const el = setup()
    move(el, 'mouse')
    expect(el.style.getPropertyValue('--x-ry')).toBe('6.00deg')
    expect(el.style.getPropertyValue('--x-rx')).toBe('5.00deg')
  })

  it('возвращает блок на место, когда указатель ушёл', () => {
    const el = setup()
    move(el, 'mouse')
    fireEvent.pointerLeave(el)
    expect(el.style.getPropertyValue('--x-ry')).toBe('0deg')
    expect(el.style.getPropertyValue('--x-rx')).toBe('0deg')
  })

  it('не реагирует на касание пальцем', () => {
    const el = setup()
    move(el, 'touch')
    expect(el.style.getPropertyValue('--x-ry')).toBe('')
  })

  it('передаёт классы внешней сцене — карточка может тянуться на высоту ячейки', () => {
    render(
      <Tilt sceneClassName="h-full" className="h-full">
        <span>карточка</span>
      </Tilt>,
    )
    const tilt = screen.getByText('карточка').parentElement as HTMLElement
    expect(tilt).toHaveClass('x-tilt', 'h-full')
    expect(tilt.parentElement).toHaveClass('x-tilt-scene', 'h-full')
  })
})
