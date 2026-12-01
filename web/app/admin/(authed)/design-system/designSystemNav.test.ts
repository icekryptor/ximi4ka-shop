import { describe, expect, it } from 'vitest'
import { activeTab, DESIGN_SYSTEM_TABS, parseArea, requestHref } from './designSystemNav'

describe('навигация раздела «Дизайн-система»', () => {
  it('находит вкладку по адресу, неизвестный адрес — «Запросы»', () => {
    expect(activeTab('/admin/design-system/lab/backgrounds').label).toBe('Фоны и скругления')
    expect(activeTab('/admin/design-system/lab/').label).toBe('Основы')
    expect(activeTab('/admin/design-system/что-то').label).toBe('Запросы')
    expect(activeTab(null).label).toBe('Запросы')
  })

  it('у каждой вкладки свой адрес внутри раздела', () => {
    const hrefs = DESIGN_SYSTEM_TABS.map((tab) => tab.href)
    expect(new Set(hrefs).size).toBe(hrefs.length)
    for (const href of hrefs) expect(href.startsWith('/admin/design-system')).toBe(true)
  })

  it('ссылка на форму несёт раздел стенда', () => {
    expect(requestHref('backgrounds')).toBe('/admin/design-system?area=backgrounds#new-request')
    expect(requestHref(null)).toBe('/admin/design-system#new-request')
  })

  it('раздел из адреса принимается только из списка', () => {
    expect(parseArea('radius')).toBe('radius')
    expect(parseArea(['schemes', 'x'])).toBe('schemes')
    expect(parseArea('<script>')).toBeNull()
    expect(parseArea(undefined)).toBeNull()
  })
})
