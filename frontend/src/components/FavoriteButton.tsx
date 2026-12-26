import { useState } from 'react'
import { api, ApiError } from '../api/client'

interface Props {
  topicId: string
  topicName: string
  isFavorite: boolean
  /** Called straight away with the new value, and again with the old one if saving fails. */
  onChange: (isFavorite: boolean) => void
  onError: (message: string | null) => void
}

export default function FavoriteButton({ topicId, topicName, isFavorite, onChange, onError }: Props) {
  const [saving, setSaving] = useState(false)

  const toggle = async () => {
    if (saving) return
    const next = !isFavorite
    setSaving(true)
    onError(null)
    onChange(next)
    try {
      await api.setTopicFavorite(topicId, next)
    } catch (err) {
      onChange(!next)
      onError(err instanceof ApiError ? err.message : 'Failed to update favorite.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={isFavorite}
      aria-label={`Favorite ${topicName}`}
      title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
      className="shrink-0 w-10 h-10 inline-flex items-center justify-center rounded-full hover:bg-amber-100 transition-colors"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={`w-6 h-6 stroke-2 ${isFavorite ? 'fill-amber-300 stroke-stone-900' : 'fill-none stroke-stone-400'}`}
        strokeLinejoin="round"
      >
        <path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z" />
      </svg>
    </button>
  )
}
