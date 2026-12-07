import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ReactionSceneCard } from '@/components/reactionScene/ReactionSceneCard'
import { REACTION_SCENES, type ReactionSceneId } from '@/lib/reactionScene/catalog'

// Галерея всех сцен реакций из каталога: химик вычитывает здесь каждую сцену
// разом, не открывая статьи. Только для разработки: в проде отдаёт 404.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Сцены реакций — галерея',
  robots: { index: false, follow: false },
}

export default function ReactionsGalleryPage() {
  if (process.env.NODE_ENV === 'production') notFound()
  const ids = Object.keys(REACTION_SCENES) as ReactionSceneId[]
  return (
    <main className="mx-auto max-w-[1100px] px-6 py-12">
      <h1 className="font-lj-display text-4xl font-bold mb-2">Сцены реакций</h1>
      <p className="opacity-70 mb-10">
        Все сцены каталога ({ids.length}). Подпись под карточкой — id сцены.
      </p>
      <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3">
        {ids.map((id) => (
          <section key={id} data-scene-id={id}>
            <ReactionSceneCard title={id} items={[REACTION_SCENES[id]]} />
          </section>
        ))}
      </div>
    </main>
  )
}
