/**
 * Праздничная плашка «Новый год» на карточках наборов и комбо: стекло с
 * радужной переливающейся обводкой и пробегающим бликом (.x-holiday-tag в
 * globals.css). Видна только в новогодний сезон — как иней на карточках, её
 * показывает html[data-new-year] (lib/newYearDecor.ts). Без backdrop-filter:
 * карточек на странице много, а размытие подложки тормозит прокрутку и первый
 * кадр на слабых устройствах.
 */
export function HolidayTag({
  label = 'Новый год',
  className = '',
}: {
  label?: string
  className?: string
}) {
  return (
    <span className={`x-holiday-tag-slot pointer-events-none ${className}`.trim()}>
      <span className="x-holiday-tag">
        <SnowflakeIcon />
        <span className="x-holiday-tag-text">{label}</span>
      </span>
    </span>
  )
}

function SnowflakeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="x-holiday-tag-icon"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
    >
      <path d="M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7" />
      <path d="m9 3.5 3 2.5 3-2.5M9 20.5l3-2.5 3 2.5M3.6 10.6l3.7-.6-1.3-3.6M18 17.6l-1.3-3.6 3.7-.6M3.6 13.4l3.7.6-1.3 3.6M18 6.4l-1.3 3.6 3.7.6" />
    </svg>
  )
}
