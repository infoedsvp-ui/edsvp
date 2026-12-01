import { config } from './config'

/**
 * Client unique vers le Worker Cloudflare : base D1, auth par cookie signé
 * et images servies depuis R2.
 */

export type PublicationStatus = 'draft' | 'scheduled' | 'published' | 'archived'

export type Admin = {
  id: string
  email: string
  full_name?: string
  role: 'super_admin' | 'admin'
  school_id: string | null
}

export type Announcement = {
  id: string
  school_id: string | null
  author_id: string | null
  title: string
  slug: string
  excerpt: string | null
  content: string | null
  cover_url: string | null
  category: string | null
  featured: boolean
  view_count: number
  status: PublicationStatus
  scheduled_at: string | null
  published_at: string | null
  is_published: boolean
  created_at: string
  updated_at: string
}

export type AnnouncementCard = Pick<
  Announcement,
  'id' | 'title' | 'slug' | 'excerpt' | 'cover_url' | 'category' | 'featured' | 'view_count' | 'published_at'
>

export type ContactMessage = {
  id: string
  name: string
  email: string
  subject: string | null
  body: string
  is_read: boolean
  created_at: string
}

export type Student = {
  id: string
  full_name: string
  student_no: string | null
  status: string
  enrolled_at: string
}

export type AnnouncementInput = {
  title: string
  slug: string
  excerpt: string | null
  content: string | null
  cover_url: string | null
  category: string | null
  featured: boolean
  status: PublicationStatus
  scheduled_at: string | null
}

type ListParams = {
  q?: string
  categorie?: string
  annee?: string
  status?: string
  pageSize?: number
  offset?: number
  exclude?: string
  featured?: string
  preview?: boolean
}

function queryString(params: ListParams): string {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  })
  return search.toString()
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (!(init?.body instanceof FormData)) headers.set('Content-Type', 'application/json')

  const response = await fetch(`${config.apiUrl}${path}`, {
    credentials: 'include',
    ...init,
    headers,
  })

  const text = await response.text()
  let payload: { error?: string } | null = null
  try {
    payload = text ? (JSON.parse(text) as { error?: string }) : null
  } catch {
    payload = null
  }

  if (!response.ok) {
    throw new Error(payload?.error || `Erreur ${response.status}`)
  }
  return payload as T
}

/** Transforme un chemin R2 (`news/xxx.jpg`) en URL publique servant l'image. */
export function mediaUrl(path: string | null | undefined): string | null {
  if (!path) return null
  if (/^https?:\/\//i.test(path)) return path
  return `${config.apiUrl}/media/${path.replace(/^\/+/, '')}`
}

export const api = {
  // Auth
  me: () => request<{ data: Admin }>('/api/auth/me').then((result) => result.data),
  login: (email: string, password: string) =>
    request<{ data: Admin }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }).then((result) => result.data),
  logout: () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' }),

  // Public
  announcements: (params: ListParams = {}) =>
    request<{ data: Announcement[]; count: number }>(
      `/api/public/announcements${queryString(params) ? `?${queryString(params)}` : ''}`,
    ),
  announcement: (slug: string, preview = false) =>
    request<{ data: Announcement }>(
      `/api/public/announcements/${encodeURIComponent(slug)}${preview ? '?preview=1' : ''}`,
    ).then((result) => result.data),
  categories: () =>
    request<{ data: string[] }>('/api/public/categories').then((result) => result.data),
  facets: () =>
    request<{ data: { categories: string[]; years: string[] } }>('/api/public/facets').then(
      (result) => result.data,
    ),
  recordView: (id: string) =>
    request<{ ok: true }>(`/api/public/announcements/${encodeURIComponent(id)}/view`),

  // Administration
  adminAnnouncements: (params: ListParams = {}) =>
    request<{ data: Announcement[]; count: number }>(
      `/api/admin/announcements${queryString(params) ? `?${queryString(params)}` : ''}`,
    ),
  create: (payload: AnnouncementInput) =>
    request<{ ok: true }>('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  update: (id: string, payload: AnnouncementInput) =>
    request<{ ok: true }>(`/api/admin/announcements/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  remove: (id: string) =>
    request<{ ok: true }>(`/api/admin/announcements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  upload: async (file: File): Promise<string> => {
    const form = new FormData()
    form.append('file', file)
    const result = await request<{ path: string; url: string }>('/api/admin/uploads', {
      method: 'POST',
      body: form,
    })
    return result.path
  },
  stats: () =>
    request<{ data: { announcements: number; messages: number; unreadMessages: number } }>(
      '/api/admin/stats',
    ).then((result) => result.data),
  students: () =>
    request<{ data: Student[] }>('/api/admin/students').then((result) => result.data),
  messages: () =>
    request<{ data: ContactMessage[] }>('/api/admin/messages').then((result) => result.data),
  markRead: (id: string) =>
    request<{ ok: true }>(`/api/admin/messages/${encodeURIComponent(id)}`, { method: 'PATCH' }),
}
