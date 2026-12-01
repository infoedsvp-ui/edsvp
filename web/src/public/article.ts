import './styles.css'
import { api, mediaUrl } from '../lib/api'
import { config } from '../lib/config'
import { formatDate, htmlToText, sanitizeHtml } from '../lib/format'
import { createNewsCard } from './cards'

const params = new URLSearchParams(window.location.search)
const isPreview = params.get('preview') === '1'

let slug = params.get('slug') || ''
if (!slug && /^\/actualite\//.test(window.location.pathname)) {
  slug = decodeURIComponent(window.location.pathname.split('/').filter(Boolean).pop() || '')
}

const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
  document.getElementById(id) as T | null

const setMeta = (id: string, content: string) => {
  byId(id)?.setAttribute('content', content)
}

function showNotFound(message: string) {
  const state = byId('article-state')
  if (state) {
    state.innerHTML = ''
    const paragraph = document.createElement('p')
    paragraph.textContent = message
    state.appendChild(paragraph)
    const back = document.createElement('a')
    back.href = '/actualite.html'
    back.textContent = '← Retour aux actualités'
    state.appendChild(back)
  }
  const article = byId('article')
  if (article) article.hidden = true
}

async function load(): Promise<void> {
  if (!slug) {
    showNotFound('Article introuvable.')
    return
  }

  if (isPreview) {
    const banner = byId('preview-banner')
    if (banner) banner.hidden = false
  }

  if (!config.apiConfigured) {
    showNotFound('L’API Cloudflare n’est pas encore configurée : l’article ne peut pas être affiché.')
    return
  }

  try {
    const item = await api.announcement(slug, isPreview)
    const description = item.excerpt || htmlToText(item.content, 160)
    const cover = mediaUrl(item.cover_url) || '/img/logo.png'
    const canonical = `${window.location.origin}/actualite/${encodeURIComponent(item.slug)}`

    document.title = `${item.title} | EDSVP`
    setMeta('meta-description', description)
    setMeta('og-title', item.title)
    setMeta('og-description', description)
    setMeta('og-image', new URL(cover, window.location.origin).href)
    byId('canonical')?.setAttribute('href', canonical)

    const article = byId('article')
    if (article) article.hidden = false
    byId('article-state')?.remove()

    const title = byId('article-title')
    if (title) title.textContent = item.title

    const category = byId('article-category')
    if (category) {
      category.textContent = item.category || 'Actualité'
      category.hidden = !item.category
    }

    const meta = byId('article-meta')
    if (meta) {
      const date = formatDate(item.published_at || item.scheduled_at || item.created_at)
      meta.textContent = `Publié le ${date}${item.view_count ? ` · ${item.view_count} vues` : ''}`
    }

    const coverImage = byId<HTMLImageElement>('article-cover')
    if (coverImage && item.cover_url) {
      coverImage.src = cover
      coverImage.alt = item.title
      coverImage.hidden = false
    }

    const content = byId('article-content')
    if (content) {
      content.innerHTML = sanitizeHtml(item.content || `<p>${item.excerpt || ''}</p>`)
    }

    const footer = byId('article-footer')
    if (footer) {
      footer.textContent = `Dernière mise à jour le ${formatDate(item.updated_at || item.created_at)}`
    }

    // Données structurées pour les moteurs de recherche.
    const jsonLd = document.createElement('script')
    jsonLd.type = 'application/ld+json'
    jsonLd.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: item.title,
      description,
      image: new URL(cover, window.location.origin).href,
      datePublished: item.published_at || item.scheduled_at || item.created_at,
      dateModified: item.updated_at || item.created_at,
      mainEntityOfPage: canonical,
    })
    document.head.appendChild(jsonLd)

    if (!isPreview) void api.recordView(item.id).catch(() => undefined)
    await loadRelated(item)
  } catch {
    showNotFound('Cet article n’existe pas ou n’est pas encore publié.')
  }
}

async function loadRelated(item: { id: string; category: string | null }): Promise<void> {
  let data: Awaited<ReturnType<typeof api.announcements>>['data'] = []
  try {
    const result = await api.announcements({
      exclude: item.id,
      categorie: item.category || undefined,
      pageSize: 3,
    })
    data = result.data

    if (data.length === 0 && item.category) {
      const fallback = await api.announcements({ exclude: item.id, pageSize: 3 })
      data = fallback.data
    }
  } catch {
    return
  }

  const container = byId('article-related')
  if (!container) return

  const section = byId('related-section')
  if (data.length === 0) {
    if (section) section.hidden = true
    return
  }

  container.replaceChildren()
  data.forEach((entry) => container.appendChild(createNewsCard(entry)))
  if (section) section.hidden = false
}

void load()
