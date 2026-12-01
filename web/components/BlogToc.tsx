import { shouldShowToc, type TocItem } from '@/lib/articleToc'

interface Props {
  items: TocItem[]
}

/**
 * Небольшое оглавление в начале статьи: якоря на h2/h3 из текста (id
 * проставляет lib/articleToc.ts). Компактное — мелкий шрифт, разделы h2
 * пронумерованы, на sm+ две колонки (порядок читается сверху вниз), h3
 * сдвинуты вправо как вложенные пункты. Меньше трёх заголовков — оглавления нет.
 */
export function BlogToc({ items }: Props) {
  if (!shouldShowToc(items)) return null
  let section = 0
  return (
    <nav
      aria-label="Содержание"
      data-blog-toc
      className="mb-10 border-l-2 border-[var(--color-lj-brand)] bg-[var(--color-lj-cream-shade)] px-5 py-4"
    >
      <p className="font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.08em] opacity-60 mb-2.5">
        Содержание
      </p>
      <ol className="sm:columns-2 sm:gap-8 text-[0.875rem] leading-[1.35]">
        {items.map((item) => {
          if (item.level === 2) section++
          return (
            <li
              key={item.id}
              data-level={item.level}
              className={`flex gap-2 break-inside-avoid py-1 ${item.level === 3 ? 'pl-7 opacity-80' : ''}`}
            >
              {item.level === 2 && (
                <span
                  aria-hidden="true"
                  className="w-5 shrink-0 font-lj-mono text-[0.75rem] leading-[1.6] text-[var(--color-lj-brand-deep)]"
                >
                  {String(section).padStart(2, '0')}
                </span>
              )}
              <a
                href={`#${item.id}`}
                className="hover:text-[var(--color-lj-brand-deep)] hover:underline hover:underline-offset-4"
              >
                {item.text}
              </a>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
