'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { ProductCategory } from '@ximi4ka-shop/shared'
import { CategoryForm } from '@/components/admin/CategoryForm'
import { RevisionsPanel } from '@/components/admin/RevisionsPanel'
import { ApiError, adminUpdateCategory, type AdminCategoryInput } from '@/lib/adminApi'

interface Props {
  initial: ProductCategory
  allCategories: Array<ProductCategory & { productCount?: number }>
}

export function CategoryEditClient({ initial, allCategories }: Props) {
  const router = useRouter()
  const [category, setCategory] = useState<ProductCategory>(initial)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)

  async function handleSubmit(input: AdminCategoryInput) {
    setSubmitting(true)
    setError(null)
    try {
      const updated = await adminUpdateCategory(category.id, input)
      setCategory(updated)
      setSavedAt(Date.now())
      router.refresh()
    } catch (err) {
      if (err instanceof ApiError) setError(err)
      else setError(new ApiError(500, 'network_error', 'Ошибка сети'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <CategoryForm
        mode="edit"
        initialValue={category}
        allCategories={allCategories}
        onSubmit={handleSubmit}
        submitting={submitting}
        error={error}
        savedAt={savedAt}
      />
      <RevisionsPanel
        entityType="product_category"
        entityId={category.id}
        onRestored={() => router.refresh()}
      />
      {/* Запас под плавающую кнопку «Сохранить» из формы. */}
      <div aria-hidden className="h-16" />
    </>
  )
}
