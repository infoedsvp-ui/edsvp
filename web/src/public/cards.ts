import { formatDate } from '../lib/format'
import { mediaUrl, type AnnouncementCard } from '../lib/api'

/** Carte d'actualité partagée entre l'accueil, la liste et les articles liés. */
export function createNewsCard(item: AnnouncementCard): HTMLElement {
  const article = document.createElement('article')
  article.className = 'edsvp-news-card'

  const cover = mediaUrl(item.cover_url)
  if (cover) {
    const image = document.createElement('img')
    image.src = cover
    image.alt = ''
    image.loading = 'lazy'
    image.className = 'edsvp-news-card__image'
    article.appendChild(image)
  }

  const content = document.createElement('div')
  content.className = 'edsvp-news-card__content'

  const meta = document.createElement('p')
  meta.className = 'edsvp-news-card__date'
  const parts = [formatDate(item.published_at), item.category].filter(Boolean)
  meta.textContent = parts.join(' · ')
  content.appendChild(meta)

  const title = document.createElement('h3')
  const link = document.createElement('a')
  link.href = `/actualite/${encodeURIComponent(item.slug)}`
  link.textContent = item.title
  title.appendChild(link)
  content.appendChild(title)

  if (item.excerpt) {
    const excerpt = document.createElement('p')
    excerpt.textContent = item.excerpt
    content.appendChild(excerpt)
  }

  const more = document.createElement('a')
  more.className = 'edsvp-news-card__link'
  more.href = link.href
  more.textContent = item.featured ? 'À la une — Lire la suite →' : 'Lire la suite →'
  content.appendChild(more)

  article.appendChild(content)
  return article
}
