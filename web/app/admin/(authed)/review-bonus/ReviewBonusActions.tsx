'use client'

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { notifyReviewBonusChanged } from '@/lib/reviewBonusEvents'
import { adminApproveReviewBonus, adminRejectReviewBonus, ApiError } from '@/lib/adminApi'

// Действия над заявкой в очереди. После успеха страница перечитывается: заявка уходит из «Ждут проверки».
export function ReviewBonusActions({ id }: { id: string }) {
  const router = useRouter()
  const reasonId = useId()
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  // После успеха кнопки заблокированы до перерисовки: router.refresh() уберёт строку.
  const [done, setDone] = useState(false)
  const inFlight = useRef(false)
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<unknown>) {
    if (inFlight.current || done) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      setDone(true)
      notifyReviewBonusChanged()
      router.refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось выполнить действие')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const btn = 'px-3 py-1.5 rounded-full text-sm font-semibold transition disabled:opacity-50'

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy || done}
          onClick={() => run(() => adminApproveReviewBonus(id))}
          className={`${btn} bg-brand text-white hover:bg-brand-dark`}
        >
          Подтвердить
        </button>
        <button
          type="button"
          disabled={busy || done}
          onClick={() => setRejecting(true)}
          className={`${btn} bg-white border border-brand-border text-brand-text-secondary hover:bg-brand-bg-soft`}
        >
          Отклонить
        </button>
      </div>
      {rejecting && (
        <div className="space-y-2">
          <label htmlFor={reasonId} className="block text-sm text-brand-text-secondary">
            Причина (увидит покупатель)
          </label>
          <textarea
            id={reasonId}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            maxLength={300}
            className="w-full rounded-xl border border-brand-border px-3 py-2 text-sm text-brand-text focus:outline-none focus:ring-2 focus:ring-brand/40"
          />
          <button
            type="button"
            disabled={busy || done}
            onClick={() => run(() => adminRejectReviewBonus(id, reason.trim() || null))}
            className={`${btn} bg-red-600 text-white hover:bg-red-700`}
          >
            Отклонить заявку
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}
