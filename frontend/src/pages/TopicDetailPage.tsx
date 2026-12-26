import { FormEvent, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import type { Entity, ListSummary, Topic } from '../types'
import ErrorBanner from '../components/ErrorBanner'
import LoadingSpinner from '../components/LoadingSpinner'
import ImageUploader from '../components/ImageUploader'
import ImagePicker from '../components/ImagePicker'
import FavoriteButton from '../components/FavoriteButton'
import FriendPicker from '../components/FriendPicker'
import EntityPicker from '../components/EntityPicker'

type Tab = 'entities' | 'lists'
type EntitySortBy = 'updatedAt' | 'name' | 'score'

const ENTITY_PAGE_SIZE = 20

export default function TopicDetailPage() {
  const { topicId } = useParams<{ topicId: string }>()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [topic, setTopic] = useState<Topic | null>(null)
  const [tab, setTab] = useState<Tab>('entities')

  const [editingTopic, setEditingTopic] = useState(false)
  const [editTopicName, setEditTopicName] = useState('')
  const [editTopicDescription, setEditTopicDescription] = useState('')
  const [editTopicIsPrivate, setEditTopicIsPrivate] = useState(false)
  const [editInvitedUserIds, setEditInvitedUserIds] = useState<string[]>([])
  const [savingTopic, setSavingTopic] = useState(false)

  const [entities, setEntities] = useState<Entity[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [activeTags, setActiveTags] = useState<string[]>([])
  const [entitySortBy, setEntitySortBy] = useState<EntitySortBy>('updatedAt')
  const [entityCreatedByMeOnly, setEntityCreatedByMeOnly] = useState(false)
  const [entityVisibleCount, setEntityVisibleCount] = useState(ENTITY_PAGE_SIZE)
  const [selectMode, setSelectMode] = useState(false)
  const [selectedEntityIds, setSelectedEntityIds] = useState<string[]>([])
  const [deletingSelected, setDeletingSelected] = useState(false)
  const [showCreateEntity, setShowCreateEntity] = useState(false)
  const [newEntityName, setNewEntityName] = useState('')
  const [newEntityDescription, setNewEntityDescription] = useState('')
  const [newEntityTags, setNewEntityTags] = useState('')
  const [newEntityImage, setNewEntityImage] = useState<File | null>(null)
  const [creatingEntity, setCreatingEntity] = useState(false)

  const [lists, setLists] = useState<ListSummary[]>([])
  const [showCreateList, setShowCreateList] = useState(false)
  const [newListName, setNewListName] = useState('')
  const [newListEntityIds, setNewListEntityIds] = useState<string[]>([])
  const [creatingList, setCreatingList] = useState(false)

  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const loadEntities = async (search?: string, tags?: string[]) => {
    if (!topicId) return
    const [entityResults, tagResults] = await Promise.all([
      api.getEntities(topicId, search, tags),
      api.getEntityTags(topicId),
    ])
    setEntities(entityResults)
    setTags(tagResults)
  }

  const loadLists = async () => {
    if (!topicId) return
    setLists(await api.getListsByTopic(topicId))
  }

  useEffect(() => {
    if (!topicId) return
    setLoading(true)
    Promise.all([api.getTopic(topicId), loadEntities(), loadLists()])
      .then(([t]) => setTopic(t))
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Failed to load topic.'))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicId])

  useEffect(() => {
    if (topic) {
      setEditTopicName(topic.name)
      setEditTopicDescription(topic.description ?? '')
      setEditTopicIsPrivate(topic.isPrivate)
      setEditInvitedUserIds(topic.sharedWith.map((u) => u.id))
    }
  }, [topic])

  const filteredSortedEntities = useMemo(() => {
    const filtered = entityCreatedByMeOnly ? entities.filter((e) => e.createdBy === user?.id) : entities
    // Unrated entities sort last under "Score" rather than tying with a genuine 0/10.
    const scoreOf = (e: Entity) => (e.ratingCount > 0 ? e.avgRating : -1)
    return [...filtered].sort((a, b) => {
      if (entitySortBy === 'name') return a.name.localeCompare(b.name)
      if (entitySortBy === 'score') return scoreOf(b) - scoreOf(a)
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    })
  }, [entities, entitySortBy, entityCreatedByMeOnly, user?.id])

  useEffect(() => {
    setEntityVisibleCount(ENTITY_PAGE_SIZE)
    setSelectedEntityIds([])
  }, [entities, entitySortBy, entityCreatedByMeOnly])

  const visibleEntities = filteredSortedEntities.slice(0, entityVisibleCount)
  const remainingEntityCount = filteredSortedEntities.length - visibleEntities.length

  const handleSearch = (e: FormEvent) => {
    e.preventDefault()
    loadEntities(search, activeTags)
  }

  const toggleTag = (tag: string) => {
    const next = activeTags.includes(tag) ? activeTags.filter((t) => t !== tag) : [...activeTags, tag]
    setActiveTags(next)
    loadEntities(search, next)
  }

  const canManageEntity = (e: Entity) => user?.id === e.createdBy || user?.role === 'Admin'

  const toggleSelectMode = () => {
    setSelectMode((v) => !v)
    setSelectedEntityIds([])
  }

  const toggleEntitySelected = (id: string) => {
    setSelectedEntityIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const handleDeleteSelected = async () => {
    if (selectedEntityIds.length === 0 || deletingSelected) return
    const count = selectedEntityIds.length
    if (!confirm(`Delete ${count} selected entit${count === 1 ? 'y' : 'ies'}? This can't be undone.`)) return
    setDeletingSelected(true)
    setError(null)
    try {
      await Promise.all(selectedEntityIds.map((id) => api.deleteEntity(id)))
      setSelectedEntityIds([])
      setSelectMode(false)
      await loadEntities(search, activeTags)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete selected entities.')
    } finally {
      setDeletingSelected(false)
    }
  }

  const handleCreateEntity = async (e: FormEvent) => {
    e.preventDefault()
    if (!topicId || !newEntityName.trim() || creatingEntity) return
    setError(null)
    setCreatingEntity(true)
    try {
      const created = await api.createEntity(
        topicId,
        newEntityName.trim(),
        newEntityDescription.trim() || undefined,
        newEntityTags.split(',').map((t) => t.trim()).filter(Boolean),
      )
      if (newEntityImage) {
        try {
          await api.uploadEntityImage(created.id, newEntityImage)
        } catch (err) {
          setError(err instanceof ApiError ? `Entity created, but the image failed to upload: ${err.message}` : 'Entity created, but the image failed to upload.')
        }
      }
      setNewEntityName('')
      setNewEntityDescription('')
      setNewEntityTags('')
      setNewEntityImage(null)
      setShowCreateEntity(false)
      await loadEntities(search, activeTags)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create entity.')
    } finally {
      setCreatingEntity(false)
    }
  }

  const handleCreateList = async (e: FormEvent) => {
    e.preventDefault()
    if (!topicId || !newListName.trim() || creatingList) return
    setError(null)
    setCreatingList(true)
    try {
      const created = await api.createList(topicId, newListName.trim())
      if (newListEntityIds.length > 0) {
        await api.replaceListEntries(created.id, newListEntityIds)
      }
      setNewListName('')
      setNewListEntityIds([])
      setShowCreateList(false)
      await loadLists()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create list.')
    } finally {
      setCreatingList(false)
    }
  }

  const handleEditTopic = async (e: FormEvent) => {
    e.preventDefault()
    if (!topicId || !editTopicName.trim() || savingTopic) return
    setError(null)
    setSavingTopic(true)
    try {
      const updated = await api.updateTopic(topicId, editTopicName.trim(), editTopicDescription.trim() || undefined, editTopicIsPrivate, editInvitedUserIds)
      setTopic(updated)
      setEditingTopic(false)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update topic.')
    } finally {
      setSavingTopic(false)
    }
  }

  const handleUploadTopicImage = async (file: File) => {
    if (!topicId) return
    setTopic(await api.uploadTopicImage(topicId, file))
  }

  const handleRemoveTopicImage = async () => {
    if (!topicId) return
    setTopic(await api.deleteTopicImage(topicId))
  }

  const handleDeleteTopic = async () => {
    if (!topicId || !topic) return
    if (!confirm(`Delete "${topic.name}"? This removes the topic but not its entities or lists.`)) return
    try {
      await api.deleteTopic(topicId)
      navigate('/topics')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete topic.')
    }
  }

  if (loading) return <LoadingSpinner />
  if (!topic) return <div className="p-6 text-center text-stone-500">Topic not found.</div>

  const canManage = user?.id === topic.createdBy || user?.role === 'Admin'

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 pb-20 sm:pb-6">
      <Link to="/topics" className="text-sm font-semibold text-fuchsia-600">&larr; All topics</Link>

      {topic.imageUrl && (
        <img
          src={topic.imageUrl}
          alt={topic.name}
          className="w-full h-40 sm:h-56 object-cover rounded-2xl border-2 border-stone-900 shadow-pop mt-3"
        />
      )}

      <div className="flex items-start justify-between mt-3 gap-3">
        <div>
          <div className="flex items-center flex-wrap gap-2">
            <h1 className="text-2xl font-display font-bold">{topic.name}</h1>
            {topic.isPrivate ? (
              <span className="pill-tag shrink-0">🔒 Private</span>
            ) : (
              <span className="pill-tag shrink-0">👥 Shared to all friends</span>
            )}
          </div>
          {topic.description && <p className="text-stone-500 text-sm mt-1">{topic.description}</p>}
          {topic.isPrivate && topic.sharedWith.length > 0 && (
            <p className="text-xs text-stone-400 mt-1">
              Shared with {topic.sharedWith.map((u) => u.displayName).join(', ')}
            </p>
          )}
        </div>
        <div className="text-sm shrink-0 flex items-center gap-3">
          <FavoriteButton
            topicId={topic.id}
            topicName={topic.name}
            isFavorite={topic.isFavorite}
            onChange={(isFavorite) => setTopic((prev) => prev && { ...prev, isFavorite })}
            onError={setError}
          />
          {canManage && (
            <>
              <button onClick={() => setEditingTopic((v) => !v)} className="btn-link">{editingTopic ? 'Cancel' : 'Edit'}</button>
              <button onClick={handleDeleteTopic} className="btn-danger-link">Delete</button>
            </>
          )}
        </div>
      </div>

      {editingTopic && (
        <form onSubmit={handleEditTopic} className="card mt-3 space-y-3">
          {canManage && (
            <ImageUploader
              imageUrl={topic.imageUrl}
              alt={topic.name}
              placeholder="🗂️"
              onUpload={handleUploadTopicImage}
              onRemove={handleRemoveTopicImage}
            />
          )}
          <input value={editTopicName} onChange={(e) => setEditTopicName(e.target.value)} className="input-field" />
          <input value={editTopicDescription} onChange={(e) => setEditTopicDescription(e.target.value)} placeholder="Description" className="input-field" />
          <div>
            <label className="flex items-center gap-2 text-sm font-semibold text-stone-700">
              <input
                type="checkbox"
                checked={!editTopicIsPrivate}
                onChange={(e) => setEditTopicIsPrivate(!e.target.checked)}
                className="w-4 h-4 rounded border-2 border-stone-900 accent-fuchsia-500"
              />
              Public (shared with all friends)
            </label>
            <p className="text-xs text-stone-400 mt-1 ml-6">
              Uncheck this to share with specific people instead.
            </p>
          </div>
          {editTopicIsPrivate && (
            <div>
              <div className="text-sm font-semibold text-stone-700 mb-2">Share with</div>
              <FriendPicker selectedIds={editInvitedUserIds} onChange={setEditInvitedUserIds} />
            </div>
          )}
          <button type="submit" disabled={savingTopic} className="btn-primary">{savingTopic ? 'Saving…' : 'Save'}</button>
        </form>
      )}

      <ErrorBanner message={error} />

      <div className="flex gap-2 mt-4 border-b-2 border-stone-200">
        <button
          onClick={() => setTab('entities')}
          className={`px-3 py-2 text-sm font-bold border-b-4 -mb-0.5 ${tab === 'entities' ? 'border-fuchsia-500 text-fuchsia-600' : 'border-transparent text-stone-500'}`}
        >
          Entities
        </button>
        <button
          onClick={() => setTab('lists')}
          className={`px-3 py-2 text-sm font-bold border-b-4 -mb-0.5 ${tab === 'lists' ? 'border-fuchsia-500 text-fuchsia-600' : 'border-transparent text-stone-500'}`}
        >
          Lists
        </button>
      </div>

      {tab === 'entities' && (
        <div className="mt-4">
          <div className="flex justify-end gap-3 mb-3">
            <button onClick={toggleSelectMode} className="btn-link">
              {selectMode ? 'Cancel' : 'Select'}
            </button>
            {!selectMode && (
              <button onClick={() => setShowCreateEntity((v) => !v)} className="btn-primary">
                {showCreateEntity ? 'Cancel' : '+ Add entity'}
              </button>
            )}
          </div>

          {selectMode && (
            <div className="card flex items-center justify-between mb-3 py-3">
              <span className="text-sm font-semibold text-stone-700">
                {selectedEntityIds.length} selected
              </span>
              <button
                onClick={handleDeleteSelected}
                disabled={selectedEntityIds.length === 0 || deletingSelected}
                className="btn-danger-link disabled:opacity-50"
              >
                {deletingSelected ? 'Deleting…' : 'Delete selected'}
              </button>
            </div>
          )}

          {showCreateEntity && (
            <form onSubmit={handleCreateEntity} className="card mb-4 space-y-3">
              <input
                placeholder="Name (e.g. Inception)"
                required
                value={newEntityName}
                onChange={(e) => setNewEntityName(e.target.value)}
                className="input-field"
              />
              <input
                placeholder="Description (optional)"
                value={newEntityDescription}
                onChange={(e) => setNewEntityDescription(e.target.value)}
                className="input-field"
              />
              <input
                placeholder="Tags, comma separated (e.g. sci-fi, thriller)"
                value={newEntityTags}
                onChange={(e) => setNewEntityTags(e.target.value)}
                className="input-field"
              />
              <p className="text-xs text-stone-400">
                Search first — each entity should exist once per topic. If it's already here, rate it instead of re-adding it.
              </p>
              <ImagePicker file={newEntityImage} onChange={setNewEntityImage} />
              <button type="submit" disabled={creatingEntity} className="btn-primary">
                {creatingEntity ? 'Adding…' : 'Add entity'}
              </button>
            </form>
          )}

          <form onSubmit={handleSearch} className="mb-3">
            <input
              placeholder="Search entities…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input-field"
            />
          </form>

          {tags.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-4">
              {tags.map((tag) => (
                <button
                  key={tag}
                  onClick={() => toggleTag(tag)}
                  className={`pill ${activeTags.includes(tag) ? 'bg-fuchsia-500 text-white' : 'bg-white text-stone-600 hover:bg-amber-100'}`}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4 mb-4">
            <label className="flex items-center gap-2 text-sm font-semibold text-stone-700">
              Sort by
              <select
                value={entitySortBy}
                onChange={(e) => setEntitySortBy(e.target.value as EntitySortBy)}
                className="input-field w-auto py-1.5"
              >
                <option value="updatedAt">Last updated</option>
                <option value="name">Name A-Z</option>
                <option value="score">Score</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm font-semibold text-stone-700">
              <input
                type="checkbox"
                checked={entityCreatedByMeOnly}
                onChange={(e) => setEntityCreatedByMeOnly(e.target.checked)}
                className="w-4 h-4 rounded border-2 border-stone-900 accent-fuchsia-500"
              />
              Created by me
            </label>
          </div>

          {entities.length === 0 ? (
            <p className="text-stone-500 text-sm">No entities yet. Add the first one.</p>
          ) : filteredSortedEntities.length === 0 ? (
            <p className="text-stone-500 text-sm">No entities match this filter.</p>
          ) : (
            <ul className="space-y-3">
              {visibleEntities.map((e) => {
                const deletable = canManageEntity(e)
                const inner = (
                  <>
                    <div className="flex items-center gap-3 min-w-0">
                      {selectMode && deletable && (
                        <input
                          type="checkbox"
                          checked={selectedEntityIds.includes(e.id)}
                          onChange={() => toggleEntitySelected(e.id)}
                          onClick={(ev) => ev.stopPropagation()}
                          className="w-4 h-4 rounded border-2 border-stone-900 accent-fuchsia-500 shrink-0"
                        />
                      )}
                      {e.imageUrl && (
                        <img src={e.imageUrl} alt="" className="w-10 h-10 rounded-xl border-2 border-stone-900 object-cover shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-bold truncate">{e.name}</div>
                        {e.tags.length > 0 && (
                          <div className="text-xs text-stone-400 mt-1">{e.tags.join(', ')}</div>
                        )}
                        {e.description && <p className="text-xs text-stone-500 mt-1 truncate">{e.description}</p>}
                      </div>
                    </div>
                    <div className="flex flex-col items-center gap-1 shrink-0">
                      {e.ratingCount > 0 && <div className="score-badge text-sm">{e.avgRating.toFixed(1)}</div>}
                      <div className="text-[10px] text-stone-400">{e.ratingCount} rating{e.ratingCount === 1 ? '' : 's'}</div>
                    </div>
                  </>
                )
                return (
                  <li key={e.id}>
                    {selectMode ? (
                      <div
                        onClick={() => deletable && toggleEntitySelected(e.id)}
                        className={`card-link flex items-center justify-between gap-3 ${deletable ? 'cursor-pointer' : 'opacity-50'} ${selectedEntityIds.includes(e.id) ? 'ring-2 ring-fuchsia-500' : ''}`}
                      >
                        {inner}
                      </div>
                    ) : (
                      <Link to={`/entities/${e.id}`} className="card-link flex items-center justify-between gap-3">
                        {inner}
                      </Link>
                    )}
                  </li>
                )
              })}
            </ul>
          )}

          {remainingEntityCount > 0 && (
            <div className="flex justify-center mt-4">
              <button onClick={() => setEntityVisibleCount((v) => v + ENTITY_PAGE_SIZE)} className="btn-link">
                Load {Math.min(remainingEntityCount, ENTITY_PAGE_SIZE)} more
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'lists' && (
        <div className="mt-4">
          <div className="flex justify-end mb-3">
            <button onClick={() => setShowCreateList((v) => !v)} className="btn-primary">
              {showCreateList ? 'Cancel' : '+ New list'}
            </button>
          </div>

          {showCreateList && (
            <form onSubmit={handleCreateList} className="card mb-4 space-y-3">
              <input
                placeholder={`List name (e.g. "${user?.displayName ?? 'My'}'s Top 10")`}
                required
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
                className="input-field"
              />
              <div>
                <div className="text-sm font-semibold text-stone-700 mb-2">Add entities (optional)</div>
                {topicId && <EntityPicker topicId={topicId} selectedIds={newListEntityIds} onChange={setNewListEntityIds} />}
              </div>
              <button type="submit" disabled={creatingList} className="btn-primary">
                {creatingList ? 'Creating…' : 'Create list'}
              </button>
            </form>
          )}

          {lists.length === 0 ? (
            <p className="text-stone-500 text-sm">No lists yet for this topic. Start one.</p>
          ) : (
            <ul className="space-y-3">
              {lists.map((l) => (
                <li key={l.id}>
                  <Link to={`/lists/${l.id}`} className="card-link flex items-center justify-between">
                    <div>
                      <div className="font-bold">{l.name}</div>
                      <div className="text-xs text-stone-400 mt-1">by {l.ownerName}</div>
                    </div>
                    <div className="text-sm text-stone-400">{l.entries.length} item{l.entries.length === 1 ? '' : 's'}</div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
