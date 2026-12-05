'use client'

import { useEffect, useRef } from 'react'

/**
 * Снегопад поверх витрины: один canvas на весь экран, клики проходят насквозь.
 *
 * Бережёт метрики и батарею: стартует после загрузки страницы в свободное время
 * (LCP и первый ввод его не ждут), плотность зависит от площади экрана, частота
 * кадров — не выше 30, во фоновой вкладке анимация стоит. При «уменьшить
 * движение» в системе снега нет совсем.
 *
 * Фон витрины светлый, поэтому снежинка — белый кружок с лиловым ободком: на
 * сиреневой бумаге её видно, на тёмных баннерах она просто белая.
 */

interface Flake {
  x: number
  y: number
  r: number
  speed: number
  drift: number
  phase: number
  alpha: number
  crystal: boolean
  spin: number
  angle: number
}

const MAX_DPR = 1.5
const AREA_PER_FLAKE = 16_000 // px² на снежинку: 1440×900 ≈ 80 шт., 375×812 ≈ 19
const MAX_FLAKES = 110
const MIN_FLAKES = 18
const FRAME_MS = 1000 / 30
const RIM = 'rgba(124, 92, 214, 0.38)'

function makeDot(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  const r = size / 2
  g.beginPath()
  g.arc(r, r, r - 1.5, 0, Math.PI * 2)
  g.fillStyle = '#fff'
  g.fill()
  g.lineWidth = 1.5
  g.strokeStyle = RIM
  g.stroke()
  return c
}

function makeCrystal(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  const r = size / 2
  g.translate(r, r)
  g.lineCap = 'round'
  const arms = () => {
    for (let i = 0; i < 6; i++) {
      g.save()
      g.rotate((Math.PI / 3) * i)
      g.beginPath()
      g.moveTo(0, 0)
      g.lineTo(0, -r * 0.86)
      g.moveTo(0, -r * 0.5)
      g.lineTo(-r * 0.2, -r * 0.68)
      g.moveTo(0, -r * 0.5)
      g.lineTo(r * 0.2, -r * 0.68)
      g.stroke()
      g.restore()
    }
  }
  g.strokeStyle = RIM
  g.lineWidth = size / 9
  arms()
  g.strokeStyle = '#fff'
  g.lineWidth = size / 18
  arms()
  return c
}

function spawn(w: number, h: number, anywhere: boolean): Flake {
  const crystal = Math.random() < 0.14
  const r = crystal ? 5 + Math.random() * 4 : 1.4 + Math.random() * 2.4
  return {
    x: Math.random() * w,
    y: anywhere ? Math.random() * h : -r * 2,
    r,
    // крупные падают быстрее — так снег выглядит объёмным
    speed: 14 + r * 7 + Math.random() * 10,
    drift: 6 + Math.random() * 14,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.55 + Math.random() * 0.45,
    crystal,
    spin: (Math.random() - 0.5) * 0.6,
    angle: Math.random() * Math.PI,
  }
}

export function Snowfall() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const flakes: Flake[] = []
    let w = 0
    let h = 0
    let raf = 0
    let last = 0
    let running = false
    const dot = makeDot(32)
    const crystal = makeCrystal(48)

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
      w = window.innerWidth
      h = window.innerHeight
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const target = Math.max(
        MIN_FLAKES,
        Math.min(MAX_FLAKES, Math.round((w * h) / AREA_PER_FLAKE)),
      )
      if (flakes.length > target) flakes.length = target
      while (flakes.length < target) flakes.push(spawn(w, h, true))
    }

    const frame = (t: number) => {
      raf = requestAnimationFrame(frame)
      const dt = last ? Math.min((t - last) / 1000, 0.1) : 0
      if (last && t - last < FRAME_MS) return
      last = t
      ctx.clearRect(0, 0, w, h)
      for (const f of flakes) {
        f.phase += dt * 0.9
        f.y += f.speed * dt
        f.x += Math.sin(f.phase) * f.drift * dt
        f.angle += f.spin * dt
        if (f.y > h + f.r * 2) Object.assign(f, spawn(w, h, false))
        if (f.x < -10) f.x = w + 10
        else if (f.x > w + 10) f.x = -10
        ctx.globalAlpha = f.alpha
        const d = f.r * 2
        if (f.crystal) {
          ctx.save()
          ctx.translate(f.x, f.y)
          ctx.rotate(f.angle)
          ctx.drawImage(crystal, -f.r, -f.r, d, d)
          ctx.restore()
        } else {
          ctx.drawImage(dot, f.x - f.r, f.y - f.r, d, d)
        }
      }
      ctx.globalAlpha = 1
    }

    const start = () => {
      if (running || document.visibilityState === 'hidden') return
      running = true
      last = 0
      raf = requestAnimationFrame(frame)
    }
    const stop = () => {
      running = false
      cancelAnimationFrame(raf)
    }
    const onVisibility = () => (document.visibilityState === 'hidden' ? stop() : start())

    let idle = 0
    const begin = () => {
      resize()
      canvas.dataset.ready = ''
      start()
      window.addEventListener('resize', resize)
      document.addEventListener('visibilitychange', onVisibility)
    }
    const schedule = () => {
      idle =
        typeof window.requestIdleCallback === 'function'
          ? window.requestIdleCallback(begin, { timeout: 3000 })
          : window.setTimeout(begin, 1500)
    }
    if (document.readyState === 'complete') schedule()
    else window.addEventListener('load', schedule, { once: true })

    return () => {
      stop()
      window.removeEventListener('load', schedule)
      if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle)
      clearTimeout(idle)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return <canvas ref={ref} aria-hidden="true" data-testid="snowfall" className="x-snowfall" />
}
