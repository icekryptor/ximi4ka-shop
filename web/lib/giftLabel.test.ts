import { describe, expect, it } from 'vitest'
import { giftLabel } from './giftLabel'

describe('giftLabel', () => {
  it('рулетка — «🎰 приз рулетки»', () => {
    expect(giftLabel({ isGift: true, giftSource: 'roulette' })).toBe('🎰 приз рулетки')
  })
  it('подарок без источника или по порогу — «🎁 подарок»', () => {
    expect(giftLabel({ isGift: true })).toBe('🎁 подарок')
    expect(giftLabel({ isGift: true, giftSource: null })).toBe('🎁 подарок')
    expect(giftLabel({ isGift: true, giftSource: 'threshold' })).toBe('🎁 подарок')
  })
  it('платная позиция — null', () => {
    expect(giftLabel({})).toBeNull()
    expect(giftLabel({ isGift: false, giftSource: null })).toBeNull()
  })
})
