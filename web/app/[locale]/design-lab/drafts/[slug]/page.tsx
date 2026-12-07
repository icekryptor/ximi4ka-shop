import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { BlockRenderer } from '@/components/blocks/BlockRenderer'
import { ArticleDiagram } from '@/components/articleDiagrams/ArticleDiagram'
import { ReactionSceneCard } from '@/components/reactionScene/ReactionSceneCard'
import { REACTION_SCENES } from '@/lib/reactionScene/catalog'
import { ARTICLE_DIAGRAMS, placeArticleDiagrams } from '@/lib/articleDiagrams'
import { addHeadingAnchors } from '@/lib/articleToc'

// Предпросмотр черновика статьи блога прямо из api/data/seo-blog-drafts.json —
// до импорта в базу. Раскладка разделов, схем и сцен та же, что на странице
// статьи; витрины товаров заменены списком slug, чтобы не ходить в api.
// Только для разработки: в проде отдаёт 404.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Предпросмотр черновика',
  robots: { index: false, follow: false },
}

interface Draft {
  slug: string
  title: string
  excerpt?: string
  blocks: unknown[]
}

type Props = { params: Promise<{ locale: string; slug: string }> }

const DRAFTS_PATH = resolve(process.cwd(), '../api/data/seo-blog-drafts.json')

function stubProductGrids(blocks: unknown[]): unknown[] {
  return blocks.map((block) => {
    const b = block as { type?: string; productSlugs?: string[]; heading?: string }
    if (b.type !== 'product_grid') return block
    const slugs = (b.productSlugs ?? []).join(', ')
    return { type: 'paragraph', html: `<p><em>[Витрина «${b.heading ?? ''}»: ${slugs}]</em></p>` }
  })
}

export default async function DraftPreviewPage({ params }: Props) {
  if (process.env.NODE_ENV === 'production') notFound()
  const { slug } = await params
  const drafts = JSON.parse(await readFile(DRAFTS_PATH, 'utf8')) as Draft[]
  const draft = drafts.find((d) => d.slug === slug)
  if (!draft) notFound()

  const { blocks } = addHeadingAnchors(stubProductGrids(draft.blocks))
  const segments = placeArticleDiagrams(blocks, ARTICLE_DIAGRAMS[draft.slug])

  return (
    <main className="mx-auto max-w-[820px] px-6 py-12 [&_[data-block=paragraph]]:max-w-none">
      <p className="font-lj-mono text-sm uppercase opacity-60 mb-4">Черновик · {draft.slug}</p>
      <h1 className="font-lj-display text-4xl font-bold mb-4">{draft.title}</h1>
      {draft.excerpt ? <p className="text-xl opacity-75 mb-10">{draft.excerpt}</p> : null}
      <div className="space-y-6">
        {segments.map((segment, i) =>
          segment.kind === 'blocks' ? (
            <BlockRenderer key={i} blocks={segment.blocks} />
          ) : segment.kind === 'scenes' ? (
            <div key={i} className="py-3">
              <ReactionSceneCard
                title={segment.title}
                items={segment.ids.map((id) => REACTION_SCENES[id])}
              />
            </div>
          ) : (
            <div key={i} className="py-3">
              <ArticleDiagram name={segment.name} />
            </div>
          ),
        )}
      </div>
    </main>
  )
}
