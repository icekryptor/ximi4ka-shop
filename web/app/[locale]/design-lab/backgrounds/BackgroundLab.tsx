'use client'

import { useState } from 'react'
import Link from 'next/link'
import { FLUID_BACKGROUNDS, fluidClassName } from './fluidBackgrounds'

const THEMES = [
  { id: 'brand', label: 'Фирменная' },
  { id: 'himichka-30', label: 'Химичка 3.0' },
  { id: 'elektrohimichka', label: 'Электро' },
  { id: 'mini-himichka', label: 'Мини' },
  { id: 'oge', label: 'ОГЭ' },
  { id: 'learn', label: 'Платформа' },
] as const

const MODS = [
  { id: 'calm', label: 'Без движения' },
  { id: 'soft', label: 'Вполсилы' },
  { id: 'night', label: 'Тёмная основа' },
  { id: 'grain', label: 'Зерно' },
] as const

type ModId = (typeof MODS)[number]['id']

/** Шкала и роли скруглений — зеркало блока «Радиусы» в design-tokens/tokens.css. */
const RADII = [
  { role: 'tag', step: 'xs · 8', use: 'Метка в карточке, чекбокс, подсказка' },
  { role: 'field', step: 'sm · 12', use: 'Поле, список выбора, пункт меню' },
  { role: 'card', step: 'md · 20', use: 'Карточка в сетке, меню, тост' },
  { role: 'panel', step: 'lg · 32', use: 'Панель, модальное окно, корзина' },
  { role: 'section', step: 'xl · 32–44', use: 'Секция-остров, герой, баннер' },
  { role: 'pill', step: 'full', use: 'Кнопка, чип, бейдж, аватар' },
] as const

/** `basePath` — где лежит стенд: в админке он живёт под /admin/design-system/lab. */
export function BackgroundLab({ basePath = '/ru/design-lab' }: { basePath?: string } = {}) {
  const [theme, setTheme] = useState<string>('brand')
  const [mods, setMods] = useState<Record<ModId, boolean>>({
    calm: false,
    soft: false,
    night: false,
    grain: false,
  })
  const [active, setActive] = useState(FLUID_BACKGROUNDS[0].cls)
  const current = FLUID_BACKGROUNDS.find((bg) => bg.cls === active) ?? FLUID_BACKGROUNDS[0]
  const dark = mods.night || current.dark

  return (
    <div className="lab min-h-screen pb-40" data-theme={theme}>
      <header className="mx-auto flex max-w-6xl flex-col gap-3 px-4 pt-10 pb-8 md:px-8">
        <Link href={basePath} className="lab-caps text-[var(--theme-accent)]">
          ← Стенд дизайн-системы
        </Link>
        <h1 className="lab-display lab-h1">Флюидные фоны</h1>
        <p className="lab-lead max-w-2xl">
          Десять рисунков на двух слоях градиентов. Цвета берутся из тройной схемы продукта,
          движение — только сдвиг и поворот слоя, без размытия.
        </p>
      </header>

      {/* ── Крупный образец выбранного фона ────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-4 md:px-8">
        <div
          data-testid="fluid-hero"
          className={`${fluidClassName(current.cls, mods)} flex min-h-[26rem] flex-col justify-end gap-6 rounded-[var(--x-radius-section)] p-6 md:p-10`}
        >
          <div
            className={`x-glass x-glass-frost ${dark ? 'x-glass-night' : ''} flex max-w-xl flex-col gap-3 rounded-[var(--x-radius-panel)] p-6`}
          >
            <span className="lab-caps">{current.source === 'scheme' ? 'Схема' : 'Спектр'}</span>
            <h2 className="lab-display lab-h2">{current.name}</h2>
            <p>
              {current.idea}. Где применять: {current.use.toLowerCase()}.
            </p>
            <code className="lab-mono text-[length:var(--x-text-small)] break-all">
              {fluidClassName(current.cls, mods)}
            </code>
          </div>
        </div>
      </section>

      {/* ── Все десять ─────────────────────────────────────────────────────── */}
      <section className="mx-auto mt-10 grid max-w-6xl gap-4 px-4 sm:grid-cols-2 md:px-8 lg:grid-cols-3">
        {FLUID_BACKGROUNDS.map((bg, index) => {
          const cardDark = mods.night || bg.dark
          return (
            <button
              key={bg.cls}
              type="button"
              aria-pressed={bg.cls === active}
              onClick={() => setActive(bg.cls)}
              className={`${fluidClassName(bg.cls, mods)} flex aspect-[4/3] cursor-pointer flex-col justify-between rounded-[var(--x-radius-panel)] p-3 text-left outline-offset-4 focus-visible:outline-3 focus-visible:outline-[var(--theme-accent)] aria-pressed:outline-3 aria-pressed:outline-[var(--x-ink)]`}
            >
              <span
                className={`lab-chip self-start ${cardDark ? 'x-glass x-glass-thin x-glass-night' : 'x-glass x-glass-thin'}`}
              >
                {String(index + 1).padStart(2, '0')} · {bg.source === 'scheme' ? 'схема' : 'спектр'}
              </span>
              <span
                className={`x-glass x-glass-frost ${cardDark ? 'x-glass-night' : ''} flex flex-col gap-1 rounded-[var(--x-radius-card)] px-4 py-3`}
              >
                <span className="lab-display lab-h3">{bg.name}</span>
                <span className="text-[length:var(--x-text-small)]">{bg.use}</span>
                <span className="lab-mono text-[length:var(--x-text-micro)] opacity-70">
                  {bg.cls}
                </span>
              </span>
            </button>
          )
        })}
      </section>

      {/* ── Скругления ─────────────────────────────────────────────────────── */}
      <section className="mx-auto mt-16 max-w-6xl px-4 md:px-8">
        <header className="mb-8 flex flex-col gap-2">
          <span className="lab-caps text-[var(--theme-accent)]">Единые правила</span>
          <h2 className="lab-display lab-h2">Скругления: шесть ролей</h2>
          <p className="max-w-2xl text-[var(--x-ink-2)]">
            В компоненте пишется роль, а не число. Вложенный элемент берёт роль на ступень ниже
            внешнего — углы остаются концентричными.
          </p>
        </header>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {RADII.map((radius) => (
            <div
              key={radius.role}
              className="x-glass x-glass-frost flex items-center gap-4 rounded-[var(--x-radius-card)] p-4"
            >
              <div
                className="x-gradient size-20 shrink-0"
                style={{
                  borderRadius: `var(--x-radius-${radius.role})`,
                  width: radius.role === 'pill' ? '7rem' : undefined,
                  height: radius.role === 'pill' ? '3rem' : undefined,
                }}
              />
              <div className="flex flex-col gap-1">
                <span className="lab-mono text-[length:var(--x-text-small)] font-semibold">
                  --x-radius-{radius.role}
                </span>
                <span className="lab-caps text-[var(--x-ink-3)]">{radius.step}</span>
                <span className="text-[length:var(--x-text-small)]">{radius.use}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Вложенность: секция → панель → карточка → поле → метка */}
        <div className="x-fluid x-fluid-solution mt-6 rounded-[var(--x-radius-section)] p-3 md:p-4">
          <div className="x-glass x-glass-frost rounded-[var(--x-radius-panel)] p-3 md:p-4">
            <div className="flex flex-col gap-3 rounded-[var(--x-radius-card)] bg-[var(--x-white)] p-3">
              <span className="lab-caps text-[var(--x-ink-3)]">
                Секция → панель → карточка → поле → метка
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  className="lab-input max-w-xs border border-[var(--x-line-strong)]"
                  placeholder="Поле: field"
                  aria-label="Образец поля"
                />
                <span className="rounded-[var(--x-radius-tag)] bg-[var(--theme-soft)] px-2 py-1 text-[length:var(--x-text-small)] text-[var(--theme-accent)]">
                  Метка: tag
                </span>
                <button type="button" className="lab-btn lab-btn-accent">
                  Кнопка: pill
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Панель управления ──────────────────────────────────────────────── */}
      <div className="x-glass x-glass-thick fixed inset-x-2 bottom-2 z-30 mx-auto flex max-w-fit flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-[var(--x-radius-panel)] px-4 py-3">
        <div className="lab-seg" role="group" aria-label="Схема">
          {THEMES.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={option.id === theme}
              onClick={() => setTheme(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="lab-seg" role="group" aria-label="Модификаторы">
          {MODS.map((mod) => (
            <button
              key={mod.id}
              type="button"
              aria-pressed={mods[mod.id]}
              onClick={() => setMods((prev) => ({ ...prev, [mod.id]: !prev[mod.id] }))}
            >
              {mod.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
