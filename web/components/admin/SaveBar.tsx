'use client'

import { useEffect, useState, type ReactNode, type RefObject } from 'react'

const SAVED_BADGE_MS = 3000

// Ctrl/Cmd+S отправляет форму вместо браузерного «Сохранить страницу как…».
// Пока идёт сохранение, сочетание глушится, но форма повторно не уходит.
export function useSaveShortcut(formRef: RefObject<HTMLFormElement | null>, disabled: boolean) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const isS = e.code === 'KeyS' || e.key.toLowerCase() === 's'
      if (!isS || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return
      e.preventDefault()
      if (!disabled) formRef.current?.requestSubmit()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [formRef, disabled])
}

interface SaveBarProps {
  submitting: boolean
  label: string
  // Текст ошибки сохранения: показываем у кнопки, а не в конце длинной формы.
  error?: ReactNode
  // Метка времени последнего успешного сохранения — на 3 секунды «Сохранено».
  savedAt?: number | null
  disabled?: boolean
}

// Кнопка сохранения, закреплённая в правом нижнем углу: формы админки длинные,
// и листать до конца ради «Сохранить» неудобно. Рендерится внутри <form>.
export function SaveBar({ submitting, label, error, savedAt, disabled }: SaveBarProps) {
  // Какое сохранение уже «погасло»: плашка видна, пока savedAt свежий.
  const [expiredSavedAt, setExpiredSavedAt] = useState<number | null>(null)
  const savedVisible = Boolean(savedAt) && savedAt !== expiredSavedAt && !submitting

  useEffect(() => {
    if (!savedAt) return
    const t = window.setTimeout(() => setExpiredSavedAt(savedAt), SAVED_BADGE_MS)
    return () => window.clearTimeout(t)
  }, [savedAt])

  return (
    <>
      <div
        data-save-bar
        className="fixed bottom-6 right-6 z-40 flex max-w-[calc(100vw-3rem)] flex-col items-end gap-2"
      >
        {error ? (
          <div
            role="alert"
            className="max-w-sm p-3 rounded-xl bg-red-50 text-red-700 text-sm shadow-lg border border-red-200"
          >
            {error}
          </div>
        ) : null}
        <div className="flex items-center gap-3">
          {savedVisible ? (
            <span
              role="status"
              data-testid="saved-indicator"
              className="px-3 py-1.5 rounded-full bg-green-50 text-green-700 text-sm font-medium shadow"
            >
              Сохранено
            </span>
          ) : null}
          <button
            type="submit"
            disabled={disabled ?? submitting}
            title="Ctrl+S / ⌘S"
            className="px-6 py-3 rounded-full bg-brand text-white font-semibold shadow-lg shadow-brand/30 hover:brightness-110 disabled:opacity-50"
          >
            {submitting ? 'Сохранение...' : label}
          </button>
        </div>
      </div>
      {/* Запас снизу, чтобы плавающая кнопка не закрывала последний блок формы. */}
      <div aria-hidden className="h-12" />
    </>
  )
}
