import { describe, expect, it } from 'vitest'
import { rateLimitWaitText } from './rateLimitWait'

describe('rateLimitWaitText', () => {
  it.each([
    [1, 'через 1 минуту'],
    [60, 'через 1 минуту'],
    [61, 'через 2 минуты'],
    [37 * 60, 'через 37 минут'],
    [21 * 60, 'через 21 минуту'],
    [3600, 'через 60 минут'],
  ])('%i с → «%s»', (sec, text) => {
    expect(rateLimitWaitText({ retryAfterSec: sec })).toBe(text)
  })

  it.each([
    undefined,
    null,
    {},
    { retryAfterSec: '60' },
    { retryAfterSec: 0 },
    { retryAfterSec: NaN },
  ])('без срока от сервера — null (%o)', (details) => {
    expect(rateLimitWaitText(details)).toBeNull()
  })
})
