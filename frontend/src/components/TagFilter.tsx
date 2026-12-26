export default function TagFilter({
  tags,
  activeTags,
  onToggle,
  className = '',
}: {
  tags: string[]
  activeTags: string[]
  onToggle: (tag: string) => void
  className?: string
}) {
  if (tags.length === 0) return null

  return (
    <div role="group" aria-label="Filter by tag" className={`flex flex-wrap gap-2 ${className}`}>
      {tags.map((tag) => (
        <button
          key={tag}
          type="button"
          aria-pressed={activeTags.includes(tag)}
          onClick={() => onToggle(tag)}
          className={`pill ${activeTags.includes(tag) ? 'bg-fuchsia-500 text-white' : 'bg-white text-stone-600 hover:bg-amber-100'}`}
        >
          {tag}
        </button>
      ))}
    </div>
  )
}
