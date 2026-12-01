import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  api,
  mediaUrl,
  type Announcement,
  type AnnouncementInput,
  type PublicationStatus,
} from '../lib/api'
import { formatDateTime, slugify } from '../lib/format'
import Editor from './Editor'

const PAGE_SIZE = 10

const STATUS_LABELS: Record<PublicationStatus, string> = {
  draft: 'Brouillon',
  scheduled: 'Planifié',
  published: 'Publié',
  archived: 'Archivé',
}

type FormState = {
  title: string
  slug: string
  excerpt: string
  category: string
  content: string
  coverUrl: string
  status: PublicationStatus
  scheduledAt: string
  featured: boolean
}

function emptyForm(): FormState {
  return {
    title: '',
    slug: '',
    excerpt: '',
    category: '',
    content: '',
    coverUrl: '',
    status: 'draft',
    scheduledAt: '',
    featured: false,
  }
}

function toForm(item: Announcement): FormState {
  return {
    title: item.title,
    slug: item.slug,
    excerpt: item.excerpt || '',
    category: item.category || '',
    content: item.content || '',
    coverUrl: item.cover_url || '',
    status: item.status,
    scheduledAt: item.scheduled_at ? item.scheduled_at.slice(0, 16) : '',
    featured: item.featured,
  }
}

function toPayload(form: FormState, status = form.status): AnnouncementInput {
  return {
    title: form.title.trim(),
    slug: slugify(form.slug || form.title),
    excerpt: form.excerpt.trim() || null,
    content: form.content || null,
    cover_url: form.coverUrl || null,
    category: form.category.trim() || null,
    featured: form.featured,
    status,
    scheduled_at:
      status === 'scheduled' && form.scheduledAt
        ? new Date(form.scheduledAt).toISOString()
        : null,
  }
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Erreur inconnue')

export default function PublicationManager() {
  const [items, setItems] = useState<Announcement[]>([])
  const [categories, setCategories] = useState<string[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | PublicationStatus>('all')
  const [categoryFilter, setCategoryFilter] = useState('all')

  // undefined = formulaire fermé, null = création, Announcement = modification
  const [editing, setEditing] = useState<Announcement | null | undefined>(undefined)
  const [form, setForm] = useState<FormState>(emptyForm())
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)

  const load = useCallback(async () => {
    try {
      const result = await api.adminAnnouncements({
        q: search,
        status: statusFilter === 'all' ? undefined : statusFilter,
        categorie: categoryFilter === 'all' ? undefined : categoryFilter,
        pageSize: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      })
      setItems(result.data)
      setTotal(result.count)
    } catch (error) {
      setNotice(`Chargement impossible : ${errorText(error)}`)
    }
  }, [page, search, statusFilter, categoryFilter])

  const loadCategories = useCallback(async () => {
    try {
      const facets = await api.facets()
      setCategories(facets.categories)
    } catch {
      // Silencieux : les catégories sont un confort, pas un blocage.
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    void loadCategories()
  }, [loadCategories])

  const uploadImage = async (file: File): Promise<string | null> => {
    setUploading(true)
    setNotice('')
    try {
      return await api.upload(file)
    } catch (error) {
      setNotice(`Téléversement impossible : ${errorText(error)}`)
      return null
    } finally {
      setUploading(false)
    }
  }

  const coverSelected = async (file: File | undefined) => {
    if (!file) return
    const path = await uploadImage(file)
    if (path) setForm((current) => ({ ...current, coverUrl: path }))
  }

  const openCreate = () => {
    setForm(emptyForm())
    setEditing(null)
    setNotice('')
  }

  const openEdit = (item: Announcement) => {
    setForm(toForm(item))
    setEditing(item)
    setNotice('')
  }

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!form.title.trim()) {
      setNotice('Le titre est obligatoire.')
      return
    }

    setSaving(true)
    setNotice('')
    const payload = toPayload(form)
    try {
      if (editing) await api.update(editing.id, payload)
      else await api.create(payload)
      setEditing(undefined)
      setNotice(editing ? 'Publication mise à jour.' : 'Publication créée.')
      await Promise.all([load(), loadCategories()])
    } catch (error) {
      setNotice(`Enregistrement impossible : ${errorText(error)}`)
    } finally {
      setSaving(false)
    }
  }

  const toggleStatus = async (item: Announcement) => {
    const next: PublicationStatus = item.status === 'published' ? 'draft' : 'published'
    try {
      await api.update(item.id, toPayload(toForm(item), next))
      await load()
    } catch (error) {
      setNotice(`Erreur : ${errorText(error)}`)
    }
  }

  const remove = async (item: Announcement) => {
    if (!window.confirm(`Supprimer définitivement « ${item.title} » ?`)) return
    try {
      await api.remove(item.id)
      setNotice('Publication supprimée.')
      await Promise.all([load(), loadCategories()])
    } catch (error) {
      setNotice(`Suppression impossible : ${errorText(error)}`)
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <>
      <div className="section-head">
        <div>
          <h1>Publications</h1>
          <p className="muted">Rédigez, planifiez et publiez les actualités du site.</p>
        </div>
        <button className="button primary" type="button" onClick={openCreate}>
          + Nouvelle publication
        </button>
      </div>

      {notice && <div className="inline-notice">{notice}</div>}

      <section className="panel">
        <div className="filters">
          <input
            type="search"
            placeholder="Rechercher un titre…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(0)
            }}
          />
          <select
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as 'all' | PublicationStatus)
              setPage(0)
            }}
          >
            <option value="all">Tous les statuts</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <select
            value={categoryFilter}
            onChange={(event) => {
              setCategoryFilter(event.target.value)
              setPage(0)
            }}
          >
            <option value="all">Toutes les catégories</option>
            {categories.map((category) => (
              <option key={category} value={category}>{category}</option>
            ))}
          </select>
        </div>

        {items.length === 0 ? (
          <p className="muted">Aucune publication pour ces filtres.</p>
        ) : (
          <ul className="publication-list">
            {items.map((item) => {
              const cover = mediaUrl(item.cover_url)
              return (
                <li key={item.id}>
                  {cover && <img src={cover} alt="" className="publication-thumb" />}
                  <div className="publication-info">
                    <div className="publication-title">
                      <strong>{item.title}</strong>
                      {item.featured && <span className="badge accent">À la une</span>}
                    </div>
                    <small>
                      <span className={`badge ${item.status}`}>{STATUS_LABELS[item.status]}</span>
                      {item.category ? ` ${item.category} · ` : ' '}
                      {item.published_at
                        ? `Publié le ${formatDateTime(item.published_at)}`
                        : item.scheduled_at
                          ? `Prévu le ${formatDateTime(item.scheduled_at)}`
                          : `Créé le ${formatDateTime(item.created_at)}`}
                      {' · '}{item.view_count} vues
                    </small>
                  </div>
                  <div className="publication-actions">
                    <button className="button small" type="button" onClick={() => openEdit(item)}>Modifier</button>
                    <button
                      className="button small"
                      type="button"
                      onClick={() => window.open(`article.html?slug=${encodeURIComponent(item.slug)}&preview=1`, '_blank')}
                    >
                      Aperçu
                    </button>
                    <button className="button small" type="button" onClick={() => void toggleStatus(item)}>
                      {item.status === 'published' ? 'Dépublier' : 'Publier'}
                    </button>
                    <button className="button small danger" type="button" onClick={() => void remove(item)}>
                      Supprimer
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {total > PAGE_SIZE && (
          <div className="pagination">
            <button className="button small" type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
              ← Précédent
            </button>
            <span>Page {page + 1} / {pageCount}</span>
            <button
              className="button small"
              type="button"
              disabled={page + 1 >= pageCount}
              onClick={() => setPage(page + 1)}
            >
              Suivant →
            </button>
          </div>
        )}
      </section>

      {editing !== undefined && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setEditing(undefined)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="publication-form-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-head">
              <h2 id="publication-form-title">{editing ? 'Modifier la publication' : 'Nouvelle publication'}</h2>
              <button className="button small" type="button" onClick={() => setEditing(undefined)}>Fermer ✕</button>
            </div>

            <form className="admin-form" onSubmit={(event) => void save(event)}>
              <label>
                Titre *
                <input
                  required
                  value={form.title}
                  onChange={(event) => set('title', event.target.value)}
                  onBlur={() => {
                    if (!form.slug) set('slug', slugify(form.title))
                  }}
                />
              </label>

              <label>
                Slug (adresse de l’article)
                <input
                  value={form.slug}
                  onChange={(event) => set('slug', slugify(event.target.value))}
                  placeholder="genere-automatiquement"
                />
              </label>

              <label>
                Résumé
                <input value={form.excerpt} onChange={(event) => set('excerpt', event.target.value)} />
              </label>

              <div className="form-row">
                <label>
                  Catégorie
                  <input
                    list="publication-categories"
                    value={form.category}
                    onChange={(event) => set('category', event.target.value)}
                    placeholder="Vie scolaire, Sports…"
                  />
                  <datalist id="publication-categories">
                    {categories.map((category) => <option key={category} value={category} />)}
                  </datalist>
                </label>
                <label>
                  Statut
                  <select
                    value={form.status}
                    onChange={(event) => set('status', event.target.value as PublicationStatus)}
                  >
                    <option value="draft">Brouillon (invisible)</option>
                    <option value="scheduled">Planifié (date ci-dessous)</option>
                    <option value="published">Publié immédiatement</option>
                    <option value="archived">Archivé</option>
                  </select>
                </label>
              </div>

              {form.status === 'scheduled' && (
                <label>
                  Date et heure de publication
                  <input
                    type="datetime-local"
                    required
                    value={form.scheduledAt}
                    onChange={(event) => set('scheduledAt', event.target.value)}
                  />
                </label>
              )}

              <label className="checkbox-line">
                <input
                  type="checkbox"
                  checked={form.featured}
                  onChange={(event) => set('featured', event.target.checked)}
                />
                Mettre en avant sur la page d’accueil
              </label>

              <label>
                Image de couverture
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => void coverSelected(event.target.files?.[0])}
                />
              </label>
              {uploading && <p className="editor-hint">Téléversement…</p>}
              {form.coverUrl && (
                <div className="cover-preview">
                  <img src={mediaUrl(form.coverUrl) || ''} alt="Aperçu de la couverture" />
                  <button className="button small" type="button" onClick={() => set('coverUrl', '')}>
                    Retirer l’image
                  </button>
                </div>
              )}

              <div>
                <span className="field-label">Contenu</span>
                <Editor
                  value={form.content}
                  onChange={(html) => set('content', html)}
                  onUploadImage={async (file) => {
                    const path = await uploadImage(file)
                    return path ? mediaUrl(path) : null
                  }}
                />
              </div>

              <div className="modal-actions">
                {editing && (
                  <button
                    className="button"
                    type="button"
                    onClick={() => window.open(`article.html?slug=${encodeURIComponent(editing.slug)}&preview=1`, '_blank')}
                  >
                    Aperçu
                  </button>
                )}
                <button className="button" type="button" onClick={() => setEditing(undefined)}>Annuler</button>
                <button className="button primary" type="submit" disabled={saving}>
                  {saving ? 'Enregistrement…' : editing ? 'Enregistrer' : 'Créer la publication'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
