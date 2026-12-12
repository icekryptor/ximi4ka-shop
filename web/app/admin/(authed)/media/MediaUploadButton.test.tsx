import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, createEvent } from '@testing-library/react'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

import { MediaUploadButton } from './MediaUploadButton'

describe('MediaUploadButton — загрузка в медиатеку', () => {
  const fetchMock = vi.fn<typeof fetch>()
  const origFetch = global.fetch

  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch
    document.cookie = 'ximi4ka_shop_csrf=csrf-abc'
    fetchMock.mockReset()
    refresh.mockReset()
  })

  afterEach(() => {
    global.fetch = origFetch
    document.cookie = 'ximi4ka_shop_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT'
  })

  it('файлы, перетащенные на страницу медиатеки, загружаются', async () => {
    fetchMock.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({ data: { url: '/uploads/2026/12/a.png', filename: 'a.png', size: 1 } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    )
    render(
      <div data-testid="page">
        <MediaUploadButton />
      </div>,
    )
    expect(screen.getByText(/перетащите файлы на страницу/i)).toBeInTheDocument()
    const target = screen.getByTestId('page')
    const files = [
      new File(['a'], 'a.png', { type: 'image/png' }),
      new File(['b'], 'b.png', { type: 'image/png' }),
    ]
    const drop = createEvent.drop(target, { dataTransfer: { files, types: ['Files'] } })
    fireEvent(target, drop)
    expect(drop.defaultPrevented).toBe(true)
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    const uploads = fetchMock.mock.calls.filter(([u]) => String(u).includes('/media/upload'))
    expect(uploads).toHaveLength(2)
  })
})
