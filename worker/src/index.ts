import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'

// ---------------------------------------------------------------------
// Bindings Cloudflare
// ---------------------------------------------------------------------
type Bindings = {
  DB: D1Database
  MEDIA: R2Bucket
  SESSION_SECRET: string
  ALLOWED_ORIGIN?: string
  SITE_URL?: string
  CONTACT_SCHOOL_ID?: string
}

type SessionPayload = {
  sub: string
  email: string
  role: string
  school_id: string | null
  exp: number
}

type Variables = { session: SessionPayload }

type App = { Bindings: Bindings; Variables: Variables }
type AppContext = Context<App>

const app = new Hono<App>()

const SESSION_COOKIE = 'edsvp_session'
const SESSION_MAX_AGE = 60 * 60 * 8 // 8 heures
const nowIso = () => new Date().toISOString()

// ---------------------------------------------------------------------
// Crypto : sessions signées et mots de passe PBKDF2 (Web Crypto natif)
// ---------------------------------------------------------------------
function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): Uint8Array {
  const padded =
    value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)
  const binary = atob(padded)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

async function hmac(message: string, secret: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)),
  )
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let difference = 0
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index)
  }
  return difference === 0
}

async function createSession(payload: SessionPayload, secret: string): Promise<string> {
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)))
  return `${body}.${toBase64Url(await hmac(body, secret))}`
}

async function readSession(token: string | undefined, secret: string): Promise<SessionPayload | null> {
  if (!token) return null
  const [body, signature, extra] = token.split('.')
  if (!body || !signature || extra) return null
  if (!constantTimeEqual(signature, toBase64Url(await hmac(body, secret)))) return null
  try {
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(body))) as SessionPayload
    if (!payload.exp || payload.exp <= Date.now()) return null
    return payload
  } catch {
    return null
  }
}

async function derivePassword(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      key,
      256,
    ),
  )
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, rawIterations, rawSalt, rawHash] = stored.split('$')
  if (scheme !== 'pbkdf2' || !rawIterations || !rawSalt || !rawHash) return false
  const derived = await derivePassword(
    password,
    fromBase64Url(rawSalt),
    Number(rawIterations) || 100_000,
  )
  return constantTimeEqual(toBase64Url(derived), rawHash)
}

function cookieValue(header: string | undefined, name: string): string | undefined {
  return header
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1)
}

function setSessionCookie(c: AppContext, token: string, maxAge = SESSION_MAX_AGE): void {
  const secure = new URL(c.req.url).protocol === 'https:' ? '; Secure' : ''
  // Pages et Worker sur des domaines différents = cross-site : il faut SameSite=None.
  // On compare l'Origin de la requête à l'origine du Worker, pas à ALLOWED_ORIGIN :
  // ALLOWED_ORIGIN est précisément l'Origin de Pages dans le mode deux domaines.
  const workerHost = new URL(c.req.url).hostname
  const requestOrigin = c.req.header('Origin')
  const requestHost = requestOrigin ? new URL(requestOrigin).hostname : null
  // Le port ne compte pas pour SameSite : localhost:5173 -> localhost:8787 reste same-site.
  const crossSite = Boolean(requestHost && requestHost !== workerHost)
  const sameSite = crossSite ? 'None' : 'Lax'
  c.header(
    'Set-Cookie',
    `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=${sameSite}; Path=/; Max-Age=${maxAge}${secure}`,
  )
}

// ---------------------------------------------------------------------
// Utilitaires généraux
// ---------------------------------------------------------------------
const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

function cleanString(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
}

// ---------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------
app.use('/api/*', async (c, next) => {
  // Avec des cookies, on ne renvoie jamais '*' : on réplique l'Origin
  // uniquement si aucune origine autorisée n'est configurée (développement).
  const requestOrigin = c.req.header('Origin')
  const origin = c.env.ALLOWED_ORIGIN || requestOrigin || '*'
  const middleware = cors({
    origin,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type'],
    credentials: origin !== '*',
    maxAge: 86400,
  })
  return middleware(c, next)
})

app.use('/api/admin/*', async (c, next) => {
  if (!c.env.SESSION_SECRET) {
    return c.json({ error: 'SESSION_SECRET non défini sur le Worker' }, 500)
  }
  const token = cookieValue(c.req.header('Cookie'), SESSION_COOKIE)
  const session = await readSession(token, c.env.SESSION_SECRET)
  if (!session) return c.json({ error: 'Non authentifié' }, 401)
  c.set('session', session)
  await next()
})

// ---------------------------------------------------------------------
// Types et requêtes D1
// ---------------------------------------------------------------------
type AnnouncementRow = {
  id: string
  school_id: string | null
  author_id: string | null
  title: string
  slug: string
  excerpt: string | null
  content: string | null
  cover_url: string | null
  category: string | null
  featured: number
  view_count: number
  status: string
  scheduled_at: string | null
  published_at: string | null
  is_published: number
  created_at: string
  updated_at: string
}

const ANN_COLUMNS =
  'id, school_id, author_id, title, slug, excerpt, content, cover_url, category, ' +
  'featured, view_count, status, scheduled_at, published_at, is_published, created_at, updated_at'

function mapAnnouncement(row: AnnouncementRow) {
  return {
    ...row,
    featured: Boolean(row.featured),
    is_published: Boolean(row.is_published),
  }
}

/** Visibilité publique : publié, ou planifié dont l'heure est passée. */
function visibleClause(): string {
  return `((status = 'published' and (published_at is null or published_at <= ?))
    or (status = 'scheduled' and scheduled_at is not null and scheduled_at <= ?))`
}

function buildFilters(
  query: Record<string, string | undefined>,
  admin: boolean,
): { sql: string; binds: Array<string | number> } {
  const where: string[] = []
  const binds: Array<string | number> = []
  const now = nowIso()

  if (!admin) {
    where.push(visibleClause())
    binds.push(now, now)
  }

  const term = (query.q || '').replace(/[%_]/g, ' ').trim()
  if (term) {
    where.push('(title like ? or excerpt like ?)')
    binds.push(`%${term}%`, `%${term}%`)
  }
  if (query.categorie) {
    where.push('category = ?')
    binds.push(query.categorie)
  }
  if (query.annee && /^\d{4}$/.test(query.annee)) {
    const year = Number(query.annee)
    where.push(
      'coalesce(published_at, scheduled_at) >= ? and coalesce(published_at, scheduled_at) < ?',
    )
    binds.push(`${query.annee}-01-01T00:00:00.000Z`, `${year + 1}-01-01T00:00:00.000Z`)
  }
  if (query.featured === '1') where.push('featured = 1')
  if (query.exclude) {
    where.push('id != ?')
    binds.push(query.exclude)
  }
  if (admin && query.status) {
    where.push('status = ?')
    binds.push(query.status)
  }

  return { sql: where.length ? `where ${where.join(' and ')}` : '', binds }
}

async function listAnnouncements(c: AppContext, admin = false) {
  if (!c.env.DB) return { data: [], count: 0 }
  const query = c.req.query()
  const { sql, binds } = buildFilters(query, admin)
  const limit = Math.min(Math.max(Number(query.pageSize) || 9, 1), 50)
  const offset = Math.max(Number(query.offset) || 0, 0)

  const countRow = await c.env.DB.prepare(`select count(*) as total from announcements ${sql}`)
    .bind(...binds)
    .first<{ total: number }>()

  const result = await c.env.DB.prepare(
    `select ${ANN_COLUMNS} from announcements ${sql}
     order by featured desc, coalesce(published_at, scheduled_at) desc, created_at desc limit ? offset ?`,
  )
    .bind(...binds, limit, offset)
    .all<AnnouncementRow>()

  return {
    data: (result.results ?? []).map(mapAnnouncement),
    count: countRow?.total ?? 0,
  }
}

// ---------------------------------------------------------------------
// Routes publiques
// ---------------------------------------------------------------------
app.get('/api/health', (c) =>
  c.json({ status: 'ok', service: 'edsvp-api', time: new Date().toISOString() }),
)

app.get('/api/public/announcements', async (c) => {
  const { data, count } = await listAnnouncements(c)
  c.header('Cache-Control', 'public, max-age=30, s-maxage=120')
  return c.json({ data, count })
})

// Alias conservé pour l'ancien code du site.
app.get('/api/news', async (c) => {
  const { data } = await listAnnouncements(c)
  return c.json({ data: data.slice(0, 20) })
})

app.get('/api/public/announcements/:id/view', async (c) => {
  if (!c.env.DB) return c.json({ ok: false }, 503)
  const now = nowIso()
  await c.env.DB.prepare(
    `update announcements set view_count = view_count + 1
     where id = ? and ${visibleClause()}`,
  )
    .bind(c.req.param('id'), now, now)
    .run()
  return c.json({ ok: true })
})

app.get('/api/public/announcements/:slug', async (c) => {
  if (!c.env.DB) return c.json({ error: 'Base non configurée' }, 503)
  const preview = c.req.query('preview') === '1'
  const session = preview
    ? await readSession(cookieValue(c.req.header('Cookie'), SESSION_COOKIE), c.env.SESSION_SECRET)
    : null
  if (preview && !session) return c.json({ error: 'Aperçu réservé aux admins' }, 401)

  const sql = preview
    ? `select ${ANN_COLUMNS} from announcements where slug = ?`
    : `select ${ANN_COLUMNS} from announcements where slug = ? and ${visibleClause()}`
  const binds: Array<string> = preview
    ? [c.req.param('slug')]
    : [c.req.param('slug'), nowIso(), nowIso()]

  const row = await c.env.DB.prepare(sql).bind(...binds).first<AnnouncementRow>()
  if (!row) return c.json({ error: 'Article introuvable' }, 404)
  return c.json({ data: mapAnnouncement(row) })
})

app.get('/api/public/categories', async (c) => {
  if (!c.env.DB) return c.json({ data: [] })
  const now = nowIso()
  const result = await c.env.DB.prepare(
    `select distinct category from announcements
     where category is not null and ${visibleClause()} order by category`,
  )
    .bind(now, now)
    .all<{ category: string }>()
  return c.json({ data: (result.results ?? []).map((row) => row.category) })
})

app.get('/api/public/facets', async (c) => {
  if (!c.env.DB) return c.json({ data: { categories: [], years: [] } })
  const now = nowIso()
  const [categories, years] = await Promise.all([
    c.env.DB.prepare(
      `select distinct category from announcements
       where category is not null and ${visibleClause()} order by category`,
    )
      .bind(now, now)
      .all<{ category: string }>(),
    c.env.DB.prepare(
      `select distinct substr(coalesce(published_at, scheduled_at), 1, 4) as year
       from announcements
       where coalesce(published_at, scheduled_at) is not null and ${visibleClause()}
       order by year desc`,
    )
      .bind(now, now)
      .all<{ year: string }>(),
  ])
  return c.json({
    data: {
      categories: (categories.results ?? []).map((row) => row.category),
      years: (years.results ?? []).map((row) => row.year).filter((year) => /^\d{4}$/.test(year)),
    },
  })
})

app.get('/api/events', async (c) => {
  if (!c.env.DB) return c.json({ data: [] })
  const result = await c.env.DB.prepare(
    `select id, title, description, location, starts_at, ends_at from events
     where is_published = 1 and starts_at >= ? order by starts_at asc limit 20`,
  )
    .bind(nowIso())
    .all()
  return c.json({ data: result.results ?? [] })
})

app.post('/api/contact', async (c) => {
  let payload: Record<string, unknown>
  try {
    payload = await c.req.json()
  } catch {
    return c.json({ error: 'Requête invalide' }, 400)
  }

  // Honeypot : les bots remplissent ce champ caché.
  if (cleanString(payload.website, 200)) return c.json({ ok: true })

  const name = cleanString(payload.name, 120)
  const email = cleanString(payload.email, 200)
  const subject = cleanString(payload.subject, 200) || 'Message depuis le site'
  const body = cleanString(payload.message, 5000)

  if (name.length < 2 || !isEmail(email) || body.length < 10) {
    return c.json(
      { error: 'Vérifiez votre nom, votre email et votre message (10 caractères minimum).' },
      400,
    )
  }

  if (!c.env.DB) return c.json({ error: 'Base non configurée' }, 503)
  await c.env.DB.prepare(
    `insert into contact_messages (id, school_id, name, email, subject, body)
     values (?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      c.env.CONTACT_SCHOOL_ID || null,
      name,
      email,
      subject,
      body,
    )
    .run()

  return c.json({ ok: true }, 201)
})

// ---------------------------------------------------------------------
// Authentification de l'administration
// ---------------------------------------------------------------------
app.post('/api/auth/login', async (c) => {
  if (!c.env.DB || !c.env.SESSION_SECRET) {
    return c.json({ error: 'Authentification non configurée' }, 503)
  }
  let payload: { email?: unknown; password?: unknown }
  try {
    payload = await c.req.json()
  } catch {
    return c.json({ error: 'Requête invalide' }, 400)
  }

  const email = cleanString(payload.email, 200).toLowerCase()
  const password = typeof payload.password === 'string' ? payload.password : ''
  const admin = await c.env.DB.prepare(
    'select id, email, full_name, password_hash, role, school_id from admins where email = ?',
  )
    .bind(email)
    .first<{
      id: string
      email: string
      full_name: string
      password_hash: string
      role: string
      school_id: string | null
    }>()

  if (!admin || !(await verifyPassword(password, admin.password_hash))) {
    return c.json({ error: 'Email ou mot de passe incorrect.' }, 401)
  }

  const session: SessionPayload = {
    sub: admin.id,
    email: admin.email,
    role: admin.role,
    school_id: admin.school_id,
    exp: Date.now() + SESSION_MAX_AGE * 1000,
  }
  setSessionCookie(c, await createSession(session, c.env.SESSION_SECRET))
  return c.json({
    data: {
      id: admin.id,
      email: admin.email,
      full_name: admin.full_name,
      role: admin.role,
      school_id: admin.school_id,
    },
  })
})

app.post('/api/auth/logout', (c) => {
  setSessionCookie(c, '', 0)
  return c.json({ ok: true })
})

app.get('/api/auth/me', async (c) => {
  if (!c.env.SESSION_SECRET) return c.json({ error: 'Non authentifié' }, 401)
  const session = await readSession(
    cookieValue(c.req.header('Cookie'), SESSION_COOKIE),
    c.env.SESSION_SECRET,
  )
  if (!session) return c.json({ error: 'Non authentifié' }, 401)
  return c.json({
    data: {
      id: session.sub,
      email: session.email,
      role: session.role,
      school_id: session.school_id,
    },
  })
})

// ---------------------------------------------------------------------
// Administration des publications
// ---------------------------------------------------------------------
type AnnouncementInput = {
  title?: unknown
  slug?: unknown
  excerpt?: unknown
  content?: unknown
  cover_url?: unknown
  category?: unknown
  featured?: unknown
  status?: unknown
  scheduled_at?: unknown
}

function validateAnnouncement(payload: AnnouncementInput) {
  const title = cleanString(payload.title, 200)
  if (!title) return { error: 'Le titre est obligatoire.' }
  const rawSlug = cleanString(payload.slug, 200)
  const slug = slugify(rawSlug || title)
  if (!slug) return { error: 'Le slug est invalide.' }

  const status = cleanString(payload.status, 20)
  if (!['draft', 'scheduled', 'published', 'archived'].includes(status)) {
    return { error: 'Statut invalide.' }
  }
  let scheduled: string | null = null
  if (status === 'scheduled') {
    if (typeof payload.scheduled_at !== 'string' || !payload.scheduled_at) {
      return { error: 'Une date de publication est requise.' }
    }
    const date = new Date(payload.scheduled_at)
    if (Number.isNaN(date.getTime())) {
      return { error: 'La date de publication est invalide.' }
    }
    scheduled = date.toISOString()
  }

  return {
    value: {
      title,
      slug,
      excerpt: cleanString(payload.excerpt, 500) || null,
      content: typeof payload.content === 'string' ? payload.content.slice(0, 200_000) : null,
      cover_url: cleanString(payload.cover_url, 500) || null,
      category: cleanString(payload.category, 100) || null,
      featured: payload.featured === true || payload.featured === 1 ? 1 : 0,
      status,
      scheduled_at: scheduled,
    },
  }
}

app.get('/api/admin/announcements', async (c) => {
  const { data, count } = await listAnnouncements(c, true)
  return c.json({ data, count })
})

app.post('/api/admin/announcements', async (c) => {
  let payload: AnnouncementInput
  try {
    payload = await c.req.json()
  } catch {
    return c.json({ error: 'Requête invalide' }, 400)
  }
  const checked = validateAnnouncement(payload)
  if (checked.error) return c.json({ error: checked.error }, 400)
  const value = checked.value!
  const session = c.get('session')
  const now = nowIso()

  try {
    await c.env.DB.prepare(
      `insert into announcements
        (id, school_id, author_id, title, slug, excerpt, content, cover_url, category,
         featured, status, scheduled_at, published_at, is_published)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        session.school_id,
        session.sub,
        value.title,
        value.slug,
        value.excerpt,
        value.content,
        value.cover_url,
        value.category,
        value.featured,
        value.status,
        value.scheduled_at,
        value.status === 'published' ? now : null,
        value.status === 'published' ? 1 : 0,
      )
      .run()
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message.includes('UNIQUE')) {
      return c.json({ error: 'Ce slug existe déjà. Modifiez-le (ex. : ajoutez l’année).' }, 409)
    }
    throw error
  }
  return c.json({ ok: true }, 201)
})

app.put('/api/admin/announcements/:id', async (c) => {
  let payload: AnnouncementInput
  try {
    payload = await c.req.json()
  } catch {
    return c.json({ error: 'Requête invalide' }, 400)
  }
  const checked = validateAnnouncement(payload)
  if (checked.error) return c.json({ error: checked.error }, 400)
  const value = checked.value!
  const now = nowIso()

  try {
    await c.env.DB.prepare(
      `update announcements set
        title = ?, slug = ?, excerpt = ?, content = ?, cover_url = ?, category = ?,
        featured = ?, status = ?, scheduled_at = ?,
        published_at = coalesce(published_at, ?),
        is_published = ?, updated_at = ?
       where id = ?`,
    )
      .bind(
        value.title,
        value.slug,
        value.excerpt,
        value.content,
        value.cover_url,
        value.category,
        value.featured,
        value.status,
        value.scheduled_at,
        value.status === 'published' ? now : null,
        value.status === 'published' ? 1 : 0,
        now,
        c.req.param('id'),
      )
      .run()
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message.includes('UNIQUE')) {
      return c.json({ error: 'Ce slug existe déjà. Modifiez-le (ex. : ajoutez l’année).' }, 409)
    }
    throw error
  }
  return c.json({ ok: true })
})

app.delete('/api/admin/announcements/:id', async (c) => {
  const row = await c.env.DB.prepare('select cover_url from announcements where id = ?')
    .bind(c.req.param('id'))
    .first<{ cover_url: string | null }>()

  await c.env.DB.prepare('delete from announcements where id = ?').bind(c.req.param('id')).run()

  if (row?.cover_url?.startsWith('news/')) {
    await c.env.MEDIA.delete(row.cover_url)
  }
  return c.json({ ok: true })
})

app.post('/api/admin/uploads', async (c) => {
  let file: File | null = null
  try {
    file = (await c.req.formData()).get('file') as File | null
  } catch {
    return c.json({ error: 'Fichier invalide' }, 400)
  }
  if (!file || typeof file.arrayBuffer !== 'function') {
    return c.json({ error: 'Aucun fichier reçu' }, 400)
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    return c.json({ error: 'Formats acceptés : JPEG, PNG, WebP.' }, 400)
  }
  if (file.size > 5 * 1024 * 1024) {
    return c.json({ error: 'Image trop volumineuse (5 Mo maximum).' }, 400)
  }

  const extension = file.type.split('/')[1].replace('jpeg', 'jpg')
  const key = `news/${crypto.randomUUID()}.${extension}`
  await c.env.MEDIA.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type },
  })
  return c.json({ path: key, url: `/media/${key}` }, 201)
})

app.get('/api/admin/stats', async (c) => {
  const [announcements, messages, unread] = await Promise.all([
    c.env.DB.prepare('select count(*) as total from announcements').first<{ total: number }>(),
    c.env.DB.prepare('select count(*) as total from contact_messages').first<{ total: number }>(),
    c.env.DB.prepare('select count(*) as total from contact_messages where is_read = 0').first<{
      total: number
    }>(),
  ])
  return c.json({
    data: {
      announcements: announcements?.total ?? 0,
      messages: messages?.total ?? 0,
      unreadMessages: unread?.total ?? 0,
    },
  })
})

app.get('/api/admin/students', async (c) => {
  const result = await c.env.DB.prepare(
    'select id, full_name, student_no, status, enrolled_at from students order by full_name limit 200',
  ).all()
  return c.json({ data: result.results ?? [] })
})

app.get('/api/admin/messages', async (c) => {
  const result = await c.env.DB.prepare(
    'select id, name, email, subject, body, is_read, created_at from contact_messages order by created_at desc',
  ).all()
  return c.json({
    data: (result.results ?? []).map((row) => ({
      ...row,
      is_read: Boolean((row as { is_read: number }).is_read),
    })),
  })
})

app.patch('/api/admin/messages/:id', async (c) => {
  await c.env.DB.prepare('update contact_messages set is_read = 1 where id = ?')
    .bind(c.req.param('id'))
    .run()
  return c.json({ ok: true })
})

// ---------------------------------------------------------------------
// Images (R2) et sitemap
// ---------------------------------------------------------------------
app.get('/media/*', async (c) => {
  const key = decodeURIComponent(c.req.path.slice('/media/'.length))
  const object = await c.env.MEDIA.get(key)
  if (!object) return c.notFound()
  const headers = new Headers({
    'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
    'Cache-Control': 'public, max-age=31536000, immutable',
  })
  return new Response(object.body, { headers })
})

app.get('/sitemap.xml', async (c) => {
  const siteUrl = (c.env.SITE_URL || c.env.ALLOWED_ORIGIN || 'https://edsvp-site.pages.dev').replace(
    /\/$/,
    '',
  )
  const entities: Record<string, string> = {
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    '"': '&quot;',
    "'": '&apos;',
  }
  const escapeXml = (value: string) => value.replace(/[<>&"']/g, (char) => entities[char] ?? char)

  type Entry = { loc: string; lastmod?: string; changefreq: string; priority: string }
  const entries: Entry[] = [
    { loc: '/', changefreq: 'weekly', priority: '1.0' },
    { loc: '/actualite.html', changefreq: 'daily', priority: '0.8' },
    { loc: '/galerie/', changefreq: 'monthly', priority: '0.5' },
  ]

  if (c.env.DB) {
    const now = nowIso()
    const result = await c.env.DB.prepare(
      `select slug, updated_at from announcements where ${visibleClause()}
       order by published_at desc limit 1000`,
    )
      .bind(now, now)
      .all<{ slug: string; updated_at: string }>()
    ;(result.results ?? []).forEach((row) => {
      entries.push({
        loc: `/actualite/${encodeURIComponent(row.slug)}`,
        lastmod: row.updated_at?.slice(0, 10),
        changefreq: 'monthly',
        priority: '0.6',
      })
    })
  }

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    entries
      .map(
        (entry) =>
          `  <url>\n` +
          `    <loc>${escapeXml(siteUrl + entry.loc)}</loc>` +
          `${entry.lastmod ? `\n    <lastmod>${entry.lastmod}</lastmod>` : ''}\n` +
          `    <changefreq>${entry.changefreq}</changefreq>\n` +
          `    <priority>${entry.priority}</priority>\n` +
          `  </url>`,
      )
      .join('\n') +
    `\n</urlset>`

  c.header('Content-Type', 'application/xml; charset=utf-8')
  c.header('Cache-Control', 'public, max-age=3600')
  return c.body(xml)
})

app.notFound((c) => c.json({ error: 'Route introuvable' }, 404))

app.onError((error, c) => {
  console.error(error)
  return c.json({ error: 'Erreur interne' }, 500)
})

export default app
