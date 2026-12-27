import { FormEvent, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { api, ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import type { Entity, ListEntry, ListSummary } from '../types'
import DescriptionInput from '../components/DescriptionInput'
import ErrorBanner from '../components/ErrorBanner'
import LoadingSpinner from '../components/LoadingSpinner'
import TagFilter from '../components/TagFilter'
import { distinctTags, matchesTags, toggleTag } from '../utils/tags'

const PAGE_SIZE = 20

function SortableEntry({
  entry,
  index,
  entity,
  canManage,
  reordering,
  onRemove,
}: {
  entry: ListEntry
  index: number
  entity: Entity | undefined
  canManage: boolean
  reordering: boolean
  onRemove: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: entry.entityId,
    disabled: !canManage || reordering,
  })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }

  return (
    <li ref={setNodeRef} style={style} className="card py-3 flex items-center justify-between">
      <div className="flex items-center gap-3">
        {canManage && (
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label="Drag to reorder"
            className="text-stone-400 hover:text-stone-600 cursor-grab active:cursor-grabbing touch-none disabled:opacity-30"
            disabled={reordering}
          >
            ⠿
          </button>
        )}
        <span className="score-badge w-7 h-7 text-xs bg-fuchsia-100 border-fuchsia-300">{index + 1}</span>
        <div>
          <Link to={`/entities/${entry.entityId}`} className="font-semibold hover:text-fuchsia-600">
            {entity?.name ?? 'Unknown entity'}
          </Link>
          {entity && <span className="text-xs text-stone-400 ml-2">{entity.ratingCount > 0 ? `${entity.avgRating.toFixed(1)}/10` : 'unrated'}</span>}
        </div>
      </div>
      {canManage && (
        <button onClick={onRemove} disabled={reordering} className="text-rose-500 ml-1 hover:text-rose-700 disabled:opacity-30">✕</button>
      )}
    </li>
  )
}

export default function ListDetailPage() {
  const { listId } = useParams<{ listId: string }>()
  const { user } = useAuth()
  const navigate = useNavigate()

  const [list, setList] = useState<ListSummary | null>(null)
  const [entitiesById, setEntitiesById] = useState<Record<string, Entity>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [reordering, setReordering] = useState(false)

  const [addSearch, setAddSearch] = useState('')
  const [addTags, setAddTags] = useState<string[]>([])
  const [addVisibleCount, setAddVisibleCount] = useState(PAGE_SIZE)

  const load = async () => {
    if (!listId) return
    setLoading(true)
    try {
      const l = await api.getList(listId)
      setList(l)
      const topicEntities = await api.getEntities(l.topicId)
      setEntitiesById(Object.fromEntries(topicEntities.map((e) => [e.id, e])))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load list.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listId])

  useEffect(() => {
    if (list) {
      setEditName(list.name)
      setEditDescription(list.description ?? '')
    }
  }, [list])

  const orderedEntries = useMemo(
    () => (list ? [...list.entries].sort((a, b) => a.position - b.position) : []),
    [list],
  )

  const canManage = user?.id === list?.ownerId || user?.role === 'Admin'

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const persistOrder = async (entityIds: string[]) => {
    if (!listId || reordering) return false
    setReordering(true)
    try {
      setList(await api.replaceListEntries(listId, entityIds))
      return true
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update list.')
      return false
    } finally {
      setReordering(false)
    }
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id || reordering) return
    const ids = orderedEntries.map((e) => e.entityId)
    const oldIndex = ids.indexOf(active.id as string)
    const newIndex = ids.indexOf(over.id as string)
    const reorderedIds = arrayMove(ids, oldIndex, newIndex)
    setList((prev) => (prev ? { ...prev, entries: reorderedIds.map((entityId, position) => ({ entityId, position })) } : prev))
    persistOrder(reorderedIds)
  }

  const removeEntry = (entityId: string) => {
    if (reordering) return
    const ids = orderedEntries.map((e) => e.entityId).filter((id) => id !== entityId)
    persistOrder(ids)
  }

  const removeAllEntries = () => {
    if (!list || reordering) return
    const count = orderedEntries.length
    if (!confirm(`Remove ${count === 1 ? 'the only entry' : `all ${count} entries`} from "${list.name}"? This can't be undone.`)) return
    persistOrder([])
  }

  const addEntry = (entityId: string) => {
    if (reordering) return
    const ids = [...orderedEntries.map((e) => e.entityId), entityId]
    persistOrder(ids)
    setAddSearch('')
  }

  const handleEdit = async (e: FormEvent) => {
    e.preventDefault()
    if (!listId || !editName.trim() || savingEdit) return
    setSavingEdit(true)
    try {
      setList(await api.updateList(listId, editName.trim(), editDescription.trim() || undefined))
      setEditing(false)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update list.')
    } finally {
      setSavingEdit(false)
    }
  }

  const handleDelete = async () => {
    if (!listId || !list || deleting) return
    if (!confirm(`Delete "${list.name}"? This can't be undone.`)) return
    setDeleting(true)
    try {
      await api.deleteList(listId)
      navigate(`/topics/${list.topicId}`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete list.')
      setDeleting(false)
    }
  }

  if (loading) return <LoadingSpinner />
  if (!list) return <div className="p-6 text-center text-stone-500">List not found.</div>

  const candidateEntities = Object.values(entitiesById)
    .filter((e) => !orderedEntries.some((entry) => entry.entityId === e.id))
    .filter((e) => e.name.toLowerCase().includes(addSearch.toLowerCase()))
    .filter((e) => matchesTags(e, addTags))
  const visibleCandidates = candidateEntities.slice(0, addVisibleCount)
  const remainingCandidateCount = candidateEntities.length - visibleCandidates.length

  // Adds every match, including those not yet revealed by "Load more".
  const addAllCandidates = async () => {
    const count = candidateEntities.length
    if (remainingCandidateCount > 0 && !confirm(`Add all ${count} matching entities to "${list.name}"?`)) return
    const added = await persistOrder([...orderedEntries.map((e) => e.entityId), ...candidateEntities.map((e) => e.id)])
    if (added) {
      setAddSearch('')
      setAddTags([])
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 pb-20 sm:pb-6">
      <Link to={`/topics/${list.topicId}`} className="text-sm font-semibold text-fuchsia-600">&larr; Back to topic</Link>

      <ErrorBanner message={error} />

      <div className="flex items-start justify-between mt-2 gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-display font-bold">{list.name}</h1>
          {list.description && <p className="text-stone-500 text-sm mt-1 whitespace-pre-wrap break-words">{list.description}</p>}
          <div className="text-xs text-stone-400 mt-1">by {list.ownerName}</div>
        </div>
        {canManage && (
          <div className="text-sm shrink-0 flex gap-3">
            <button onClick={() => setEditing((v) => !v)} className="btn-link">{editing ? 'Cancel' : 'Edit'}</button>
            <button onClick={handleDelete} disabled={deleting} className="btn-danger-link disabled:opacity-50">
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        )}
      </div>

      {editing && (
        <form onSubmit={handleEdit} className="card mt-3 space-y-3">
          <input value={editName} onChange={(e) => setEditName(e.target.value)} className="input-field" />
          <DescriptionInput value={editDescription} onChange={setEditDescription} />
          <button type="submit" disabled={savingEdit} className="btn-primary">{savingEdit ? 'Saving…' : 'Save'}</button>
        </form>
      )}

      <div className="mt-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display font-bold">Entries</h2>
          {canManage && orderedEntries.length > 0 && (
            <button onClick={removeAllEntries} disabled={reordering} className="btn-danger-link text-sm disabled:opacity-50">
              Remove all ({orderedEntries.length})
            </button>
          )}
        </div>
        {orderedEntries.length === 0 ? (
          <p className="text-stone-500 text-sm">No entries yet. Add some below.</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={orderedEntries.map((e) => e.entityId)} strategy={verticalListSortingStrategy}>
              <ol className="space-y-2">
                {orderedEntries.map((entry, index) => (
                  <SortableEntry
                    key={entry.entityId}
                    entry={entry}
                    index={index}
                    entity={entitiesById[entry.entityId]}
                    canManage={canManage}
                    reordering={reordering}
                    onRemove={() => removeEntry(entry.entityId)}
                  />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
        )}
      </div>

      {canManage && (
        <div className="mt-6">
          <h2 className="font-display font-bold mb-3">Add from this topic</h2>
          <input
            placeholder="Search entities to add…"
            value={addSearch}
            onChange={(e) => {
              setAddSearch(e.target.value)
              setAddVisibleCount(PAGE_SIZE)
            }}
            className="input-field mb-2"
          />
          <TagFilter
            tags={distinctTags(Object.values(entitiesById))}
            activeTags={addTags}
            onToggle={(tag) => {
              setAddTags((prev) => toggleTag(prev, tag))
              setAddVisibleCount(PAGE_SIZE)
            }}
            className="mb-3"
          />
          {candidateEntities.length === 0 ? (
            <p className="text-sm text-stone-400">
              {addSearch || addTags.length > 0 ? 'No matches.' : "Every entity in this topic is already on the list."} You can create a new entity from the topic's Entities tab.
            </p>
          ) : (
            <>
              <div className="flex justify-end mb-2 text-sm">
                <button onClick={addAllCandidates} disabled={reordering} className="btn-link disabled:opacity-50">
                  Add all ({candidateEntities.length})
                </button>
              </div>
              <ul className="space-y-1">
                {visibleCandidates.map((e) => (
                  <li key={e.id}>
                    <button
                      onClick={() => addEntry(e.id)}
                      disabled={reordering}
                      className="w-full text-left bg-white border-2 border-stone-300 rounded-xl px-3 py-2 hover:border-fuchsia-400 text-sm transition-colors disabled:opacity-50"
                    >
                      {e.name}
                      {e.tags.length > 0 && <span className="block text-xs text-stone-400">{e.tags.join(', ')}</span>}
                    </button>
                  </li>
                ))}
              </ul>
              {remainingCandidateCount > 0 && (
                <div className="flex justify-center mt-2">
                  <button onClick={() => setAddVisibleCount((v) => v + PAGE_SIZE)} className="btn-link">
                    Load {Math.min(remainingCandidateCount, PAGE_SIZE)} more
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
