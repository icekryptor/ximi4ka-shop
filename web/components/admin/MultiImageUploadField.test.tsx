import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, createEvent } from '@testing-library/react'
import { MultiImageUploadField } from './ImageUploadField'

const uploaded = (url: string) =>
  new Response(JSON.stringify({ data: { url, filename: 'f', size: 1, mimeType: 'image/png' } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

describe('MultiImageUploadField — галерея товара', () => {
  const fetchMock = vi.fn<typeof fetch>()
  const origFetch = global.fetch

  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch
    document.cookie = 'ximi4ka_shop_csrf=csrf-abc'
    fetchMock.mockReset()
  })

  afterEach(() => {
    global.fetch = origFetch
    document.cookie = 'ximi4ka_shop_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT'
  })

  const gallery = [
    { url: '/uploads/old-cover.webp', alt: 'обложка' },
    { url: '/uploads/second.png', alt: '' },
  ]

  it('перетащенные файлы загружаются в галерею, браузер файл не открывает', async () => {
    fetchMock.mockResolvedValueOnce(uploaded('/uploads/2026/12/new.png'))
    const onChange = vi.fn()
    render(<MultiImageUploadField label="Галерея товара" value={gallery} onChange={onChange} />)
    const zone = screen.getByTestId('gallery-dropzone')
    const file = new File([new Uint8Array([1])], 'new.png', { type: 'image/png' })

    const drop = createEvent.drop(zone, { dataTransfer: { files: [file], types: ['Files'] } })
    fireEvent(zone, drop)

    expect(drop.defaultPrevented).toBe(true)
    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith([
        ...gallery,
        { url: '/uploads/2026/12/new.png', alt: '' },
      ])
    })
  })

  it('подсказывает, что файлы можно перетащить, и что карточка берёт первое фото', () => {
    render(<MultiImageUploadField value={gallery} onChange={() => undefined} />)
    expect(screen.getByText(/Перетащите сюда файлы/i)).toBeInTheDocument()
    expect(screen.getByText('Главное')).toBeInTheDocument()
  })

  it('«Сделать главным» ставит фото первым — его покажут карточка и каталог', () => {
    const onChange = vi.fn()
    render(<MultiImageUploadField value={gallery} onChange={onChange} />)
    // У первого фото кнопки нет: оно уже главное.
    const buttons = screen.getAllByRole('button', { name: 'Сделать главным' })
    expect(buttons).toHaveLength(1)
    fireEvent.click(buttons[0])
    expect(onChange).toHaveBeenCalledWith([gallery[1], gallery[0]])
  })

  it('«Из библиотеки» добавляет уже загруженное фото без повторной загрузки', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: 'm1',
              url: '/uploads/2026/12/lib.png',
              filename: 'lib.png',
              mimeType: 'image/png',
              size: 1,
              width: 10,
              height: 10,
              createdAt: '2026-12-06T10:00:00Z',
            },
          ],
          pagination: { limit: 40, offset: 0, total: 1 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    )
    const onChange = vi.fn()
    render(<MultiImageUploadField value={gallery} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Из библиотеки' }))
    const pick = await screen.findByRole('button', { name: /lib\.png/ })
    fireEvent.click(pick)
    expect(onChange).toHaveBeenCalledWith([
      ...gallery,
      { url: '/uploads/2026/12/lib.png', alt: '' },
    ])
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/media/upload'))).toBe(false)
  })
})
