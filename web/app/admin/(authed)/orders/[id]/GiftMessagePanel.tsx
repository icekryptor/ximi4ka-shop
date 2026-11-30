// Текст открытки из заказа: админ печатает его на карточке. Только текст
// (React экранирует), переносы строк сохраняются.
export function GiftMessagePanel({ message }: { message: string | null | undefined }) {
  if (!message) return null
  return (
    <section className="bg-white rounded-2xl border border-brand-border p-4 text-sm">
      <h2 className="text-lg font-semibold text-brand-text">Текст открытки</h2>
      <p
        data-testid="gift-message-text"
        className="mt-3 whitespace-pre-line break-words text-brand-text"
      >
        {message}
      </p>
    </section>
  )
}
