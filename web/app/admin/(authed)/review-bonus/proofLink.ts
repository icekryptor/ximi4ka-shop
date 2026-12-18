/** Ссылка из «что прислал покупатель» — только для http(s), в нормализованном виде (url.href); всё остальное (javascript:, текст) остаётся текстом. */
export function proofHref(proof: string): string | null {
  const value = proof.trim()
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}
