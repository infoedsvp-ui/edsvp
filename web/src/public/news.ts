import { api, type AnnouncementCard } from '../lib/api'
import { config } from '../lib/config'
import { createNewsCard } from './cards'

/**
 * Page « Actualités » : recherche, filtres, comptage et chargement progressif.
 * L'accueil réutilise le même moteur via `#latest-news-list` (3 derniers articles).
 */

const PAGE_SIZE = 9

type Filters = { q: string; categorie: string; annee: string }

const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
  document.getElementById(id) as T | null

function readFilters(): Filters {
  const params = new URLSearchParams(window.location.search)
  return {
    q: params.get('q') ?? '',
    categorie: params.get('categorie') ?? '',
    annee: params.get('annee') ?? '',
  }
}

function writeFilters(filters: Filters): void {
  const params = new URLSearchParams(window.location.search)
  ;(['q', 'categorie', 'annee'] as const).forEach((key) => {
    if (filters[key]) params.set(key, filters[key])
    else params.delete(key)
  })
  const search = params.toString()
  window.history.replaceState(null, '', `${window.location.pathname}${search ? `?${search}` : ''}`)
}

function message(text: string): HTMLParagraphElement {
  const paragraph = document.createElement('p')
  paragraph.className = 'edsvp-news-fallback'
  paragraph.textContent = text
  return paragraph
}

const FALLBACK =
  'L’API Cloudflare n’est pas encore configurée. Les actualités ci-dessous proviennent de l’ancien site.'

// ---------------------------------------------------------------------------
// Accueil : derniers articles
// ---------------------------------------------------------------------------
async function loadLatest(): Promise<void> {
  const container = byId('latest-news-list')
  if (!container) return

  container.replaceChildren(message('Chargement des actualités…'))

  if (!config.apiConfigured) {
    container.replaceChildren(message(FALLBACK))
    return
  }

  try {
    const { data } = await api.announcements({ pageSize: 3 })
    if (data.length === 0) {
      container.replaceChildren(message('Aucune actualité publiée pour le moment.'))
      return
    }
    container.replaceChildren()
    ;(data as AnnouncementCard[]).forEach((item) => container.appendChild(createNewsCard(item)))
  } catch {
    container.replaceChildren(message('Impossible de charger les actualités pour le moment.'))
  }
}

// ---------------------------------------------------------------------------
// Archive : recherche, filtres et pagination
// ---------------------------------------------------------------------------
async function loadArchive(): Promise<void> {
  const container = byId('news-list')
  if (!container) return
  const list = container
  const filtersBox = byId('news-filters')
  const countBox = byId('news-count')
  const moreButton = byId<HTMLButtonElement>('news-more')

  let filters = readFilters()
  let offset = 0

  const showFallback = (text: string) => {
    list.replaceChildren(message(text))
    if (countBox) countBox.textContent = ''
    if (moreButton) moreButton.hidden = true
  }

  if (!config.apiConfigured) {
    showFallback(FALLBACK)
    return
  }

  let categories: string[] = []
  let years: string[] = []
  try {
    const facets = await api.facets()
    categories = facets.categories
    years = facets.years
  } catch {
    // Les filtres restent utilisables même si les facettes échouent.
  }

  const apply = (next: Filters) => {
    filters = next
    writeFilters(filters)
    void load(true)
  }

  if (filtersBox) {
    filtersBox.replaceChildren()

    const search = document.createElement('input')
    search.type = 'search'
    search.placeholder = 'Rechercher une actualité…'
    search.value = filters.q
    search.setAttribute('aria-label', 'Rechercher une actualité')
    let debounce: number | undefined
    search.addEventListener('input', () => {
      window.clearTimeout(debounce)
      debounce = window.setTimeout(() => apply({ ...filters, q: search.value }), 300)
    })
    filtersBox.appendChild(search)

    const makeSelect = (
      label: string,
      key: 'categorie' | 'annee',
      values: string[],
      allLabel: string,
    ) => {
      const select = document.createElement('select')
      select.setAttribute('aria-label', label)

      const all = document.createElement('option')
      all.value = ''
      all.textContent = allLabel
      select.appendChild(all)

      values.forEach((value) => {
        const option = document.createElement('option')
        option.value = value
        option.textContent = value
        select.appendChild(option)
      })

      select.value = filters[key]
      select.addEventListener('change', () => apply({ ...filters, [key]: select.value }))
      filtersBox.appendChild(select)
    }

    if (categories.length) makeSelect('Catégorie', 'categorie', categories, 'Toutes les catégories')
    if (years.length) makeSelect('Année', 'annee', years, 'Toutes les années')
  }

  async function load(reset: boolean): Promise<void> {
    if (reset) {
      offset = 0
      list.replaceChildren(message('Chargement des actualités…'))
    }

    try {
      const result = await api.announcements({
        q: filters.q,
        categorie: filters.categorie,
        annee: filters.annee,
        pageSize: PAGE_SIZE,
        offset,
      })

      const firstPage = offset === 0
      if (firstPage) list.replaceChildren()

      if (firstPage && result.data.length === 0) {
        showFallback('Aucune actualité ne correspond à votre recherche.')
        return
      }

      result.data.forEach((item) => list.appendChild(createNewsCard(item)))
      offset += result.data.length

      if (countBox) {
        countBox.textContent = result.count
          ? `${result.count} publication${result.count > 1 ? 's' : ''}`
          : ''
      }
      if (moreButton) moreButton.hidden = offset >= result.count
    } catch {
      showFallback('Impossible de charger les actualités pour le moment.')
    }
  }

  if (moreButton) {
    moreButton.addEventListener('click', () => {
      moreButton.disabled = true
      void load(false).finally(() => {
        moreButton.disabled = false
      })
    })
  }

  await load(true)
}

void loadLatest()
void loadArchive()
