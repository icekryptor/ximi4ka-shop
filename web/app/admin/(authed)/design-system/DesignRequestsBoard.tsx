'use client'

import { useState } from 'react'
import type { DesignRequestArea, DesignRequestDto, DesignRequestStatus } from '@ximi4ka-shop/shared'
import {
  DESIGN_REQUEST_AREAS,
  DESIGN_REQUEST_AREA_LABELS,
  DESIGN_REQUEST_LIMITS,
  DESIGN_REQUEST_STATUSES,
  DESIGN_REQUEST_STATUS_LABELS,
} from '@ximi4ka-shop/shared/types/designRequest'
import { adminCreateDesignRequest, adminUpdateDesignRequest } from '@/lib/adminApi'

const STATUS_TONE: Record<DesignRequestStatus, string> = {
  new: 'bg-[var(--theme-soft)] text-[var(--theme-accent)]',
  accepted: 'bg-amber-100 text-amber-900',
  rejected: 'bg-red-50 text-red-700',
  done: 'bg-emerald-100 text-emerald-900',
}

const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
})

function errorText(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Не получилось. Попробуйте ещё раз.'
}

export function DesignRequestsBoard({
  initialRequests,
  canResolve,
  initialArea,
}: {
  initialRequests: DesignRequestDto[]
  /** Менять статус может только администратор (api проверяет сам). */
  canResolve: boolean
  initialArea: DesignRequestArea | null
}) {
  const [requests, setRequests] = useState(initialRequests)
  const [filter, setFilter] = useState<DesignRequestStatus | 'all'>('all')
  const [area, setArea] = useState<DesignRequestArea>(initialArea ?? 'component')
  const [target, setTarget] = useState('')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  const visible = filter === 'all' ? requests : requests.filter((r) => r.status === filter)
  const count = (status: DesignRequestStatus) => requests.filter((r) => r.status === status).length

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSending(true)
    setFormError(null)
    setSent(false)
    try {
      const created = await adminCreateDesignRequest({ area, target, title, body })
      setRequests((prev) => [created, ...prev])
      setTarget('')
      setTitle('')
      setBody('')
      setSent(true)
    } catch (err) {
      setFormError(errorText(err))
    } finally {
      setSending(false)
    }
  }

  function replace(updated: DesignRequestDto) {
    setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))
  }

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
      <section aria-labelledby="requests-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 id="requests-heading" className="text-brand-text text-2xl font-bold">
            Запросы на изменение
          </h1>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Статус">
            <FilterButton active={filter === 'all'} onClick={() => setFilter('all')}>
              Все · {requests.length}
            </FilterButton>
            {DESIGN_REQUEST_STATUSES.map((status) => (
              <FilterButton
                key={status}
                active={filter === status}
                onClick={() => setFilter(status)}
              >
                {DESIGN_REQUEST_STATUS_LABELS[status]} · {count(status)}
              </FilterButton>
            ))}
          </div>
        </div>

        {visible.length === 0 ? (
          <p className="border-brand-border text-brand-text-secondary rounded-[var(--x-radius-card)] border border-dashed bg-white p-8 text-center">
            {requests.length === 0
              ? 'Запросов пока нет. Откройте стенд, найдите, что хочется изменить, и опишите это в форме.'
              : 'С таким статусом запросов нет.'}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {visible.map((request) => (
              <RequestCard
                key={request.id}
                request={request}
                canResolve={canResolve}
                onChange={replace}
              />
            ))}
          </ul>
        )}
      </section>

      <form
        id="new-request"
        onSubmit={submit}
        className="border-brand-border flex scroll-mt-6 flex-col gap-4 rounded-[var(--x-radius-panel)] border bg-white p-6 xl:sticky xl:top-6"
      >
        <h2 className="text-brand-text text-lg font-semibold">Предложить изменение</h2>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Раздел системы
          <select
            className="input"
            value={area}
            onChange={(e) => setArea(e.target.value as DesignRequestArea)}
          >
            {DESIGN_REQUEST_AREAS.map((value) => (
              <option key={value} value={value}>
                {DESIGN_REQUEST_AREA_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Что именно менять
          <input
            className="input"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            maxLength={DESIGN_REQUEST_LIMITS.target}
            placeholder="x-fluid-plasma, --x-radius-card, карточка товара"
          />
          <span className="text-brand-text-secondary text-xs font-normal">
            Класс, токен или компонент — если знаете. Можно оставить пустым.
          </span>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Коротко
          <input
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            minLength={3}
            maxLength={DESIGN_REQUEST_LIMITS.title}
            placeholder="Плазма слишком тёмная на схеме «Мини»"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Что не так и как должно быть
          <textarea
            className="input min-h-36"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            required
            minLength={10}
            maxLength={DESIGN_REQUEST_LIMITS.body}
          />
        </label>
        {formError ? (
          <p
            role="alert"
            className="rounded-[var(--x-radius-field)] bg-red-50 p-3 text-sm text-red-700"
          >
            {formError}
          </p>
        ) : null}
        {sent ? (
          <p
            role="status"
            className="rounded-[var(--x-radius-field)] bg-emerald-50 p-3 text-sm text-emerald-800"
          >
            Запрос сохранён и появился в списке.
          </p>
        ) : null}
        <button
          type="submit"
          disabled={sending}
          className="bg-brand hover:bg-brand-dark rounded-[var(--x-radius-pill)] px-4 py-2 font-semibold text-white disabled:opacity-60"
        >
          {sending ? 'Отправляю…' : 'Отправить запрос'}
        </button>
      </form>
    </div>
  )
}

function FilterButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-[var(--x-radius-pill)] px-3 py-1 text-sm ${
        active
          ? 'bg-brand-text text-white'
          : 'border-brand-border text-brand-text border bg-white hover:bg-white/60'
      }`}
    >
      {children}
    </button>
  )
}

function RequestCard({
  request,
  canResolve,
  onChange,
}: {
  request: DesignRequestDto
  canResolve: boolean
  onChange: (updated: DesignRequestDto) => void
}) {
  const [resolution, setResolution] = useState(request.resolution ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dirty = resolution.trim() !== (request.resolution ?? '')

  async function save(status?: DesignRequestStatus) {
    setSaving(true)
    setError(null)
    try {
      onChange(await adminUpdateDesignRequest(request.id, { status, resolution }))
    } catch (err) {
      setError(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <li className="border-brand-border flex flex-col gap-3 rounded-[var(--x-radius-card)] border bg-white p-5">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`rounded-[var(--x-radius-pill)] px-2.5 py-1 font-semibold ${STATUS_TONE[request.status]}`}
        >
          {DESIGN_REQUEST_STATUS_LABELS[request.status]}
        </span>
        <span className="text-brand-text-secondary">
          {DESIGN_REQUEST_AREA_LABELS[request.area]}
        </span>
        {request.target ? (
          <code className="bg-brand-bg-soft rounded-[var(--x-radius-tag)] px-2 py-1">
            {request.target}
          </code>
        ) : null}
      </div>
      <h3 className="text-brand-text text-base font-semibold">{request.title}</h3>
      <p className="text-brand-text text-sm whitespace-pre-wrap">{request.body}</p>
      <p className="text-brand-text-secondary text-xs">
        {request.authorEmail} · {dateFormat.format(new Date(request.createdAt))}
      </p>

      {canResolve ? (
        <div className="border-brand-border flex flex-col gap-2 border-t pt-3">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Комментарий к решению
            <textarea
              className="input min-h-16 text-sm"
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              maxLength={DESIGN_REQUEST_LIMITS.resolution}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {DESIGN_REQUEST_STATUSES.filter((status) => status !== request.status).map((status) => (
              <button
                key={status}
                type="button"
                disabled={saving}
                onClick={() => save(status)}
                className="border-brand-border hover:border-brand rounded-[var(--x-radius-pill)] border px-3 py-1 text-sm disabled:opacity-60"
              >
                {DESIGN_REQUEST_STATUS_LABELS[status]}
              </button>
            ))}
            {dirty ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => save()}
                className="bg-brand rounded-[var(--x-radius-pill)] px-3 py-1 text-sm font-semibold text-white disabled:opacity-60"
              >
                Сохранить комментарий
              </button>
            ) : null}
          </div>
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          ) : null}
        </div>
      ) : request.resolution ? (
        <p className="border-brand-border text-brand-text border-t pt-3 text-sm whitespace-pre-wrap">
          <span className="font-semibold">Решение: </span>
          {request.resolution}
        </p>
      ) : null}
    </li>
  )
}
