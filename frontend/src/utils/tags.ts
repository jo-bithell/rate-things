import type { Entity } from '../types'

export function distinctTags(entities: Entity[]): string[] {
  return [...new Set(entities.flatMap((e) => e.tags))].sort((a, b) => a.localeCompare(b))
}

/** Matches entities carrying ANY of the active tags, like the API's tag filter. No active tags matches everything. */
export function matchesTags(entity: Entity, activeTags: string[]): boolean {
  return activeTags.length === 0 || entity.tags.some((t) => activeTags.includes(t))
}

export function toggleTag(activeTags: string[], tag: string): string[] {
  return activeTags.includes(tag) ? activeTags.filter((t) => t !== tag) : [...activeTags, tag]
}
