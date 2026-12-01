import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, type Admin, type Announcement, type ContactMessage, type Student } from '../lib/api'
import { config } from '../lib/config'
import PublicationManager from './PublicationManager'

type Tab = 'dashboard' | 'news' | 'contacts' | 'students'

type Stats = {
  announcements: number
  messages: number
  unreadMessages: number
}

export default function App() {
  const [admin, setAdmin] = useState<Admin | null>(null)
  const [booting, setBooting] = useState(true)
  const [tab, setTab] = useState<Tab>('dashboard')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!config.apiConfigured) {
      setBooting(false)
      return
    }
    let active = true
    void api
      .me()
      .then((value) => {
        if (active) setAdmin(value)
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setBooting(false)
      })
    return () => {
      active = false
    }
  }, [])

  const signOut = useCallback(async () => {
    try {
      await api.logout()
    } finally {
      setAdmin(null)
      setTab('dashboard')
    }
  }, [])

  if (!config.apiConfigured) {
    return (
      <div className="setup-screen">
        <h1>Administration EDSVP</h1>
        <p>
          L’API Cloudflare n’est pas encore configurée. Renseignez <code>VITE_API_URL</code> dans{' '}
          <code>web/.env</code> avec l’URL de votre Worker, puis redémarrez le serveur.
        </p>
        <a href="index.html">← Retour au site</a>
      </div>
    )
  }

  if (booting) {
    return <div className="setup-screen">Chargement…</div>
  }

  if (!admin) {
    return <Login onError={setError} error={error} onSuccess={setAdmin} />
  }

  return (
    <div className="admin-shell">
      <header className="admin-header">
        <div className="admin-brand">
          <strong>EDSVP</strong>
          <span>Administration</span>
        </div>
        <div className="admin-header__right">
          <span className="admin-email">{admin.email}</span>
          <button className="button ghost" type="button" onClick={() => void signOut()}>
            Déconnexion
          </button>
        </div>
      </header>

      <div className="admin-body">
        <nav className="admin-nav" aria-label="Navigation administration">
          {(
            [
              ['dashboard', 'Tableau de bord'],
              ['news', 'Publications'],
              ['contacts', 'Messages'],
              ['students', 'Élèves'],
            ] as Array<[Tab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={tab === key ? 'active' : ''}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
          <a href="index.html">Voir le site</a>
        </nav>

        <main className="admin-main">
          {tab === 'dashboard' && <Dashboard />}
          {tab === 'news' && <PublicationManager />}
          {tab === 'contacts' && <Contacts />}
          {tab === 'students' && <Students />}
        </main>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------
function Login({
  error,
  onError,
  onSuccess,
}: {
  error: string
  onError: (value: string) => void
  onSuccess: (admin: Admin) => void
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setPending(true)
    onError('')
    try {
      onSuccess(await api.login(email, password))
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : 'Connexion impossible.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={(event) => void submit(event)}>
        <img src="/img/logo.png" alt="EDSVP" className="login-logo" />
        <h1>Espace administration</h1>
        <p>Ecole Diocésaine Saint Vincent de Paul</p>
        {error && <div className="inline-error">{error}</div>}
        <label>
          Adresse email
          <input
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
          />
        </label>
        <label>
          Mot de passe
          <input
            type="password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
          />
        </label>
        <button className="button primary" type="submit" disabled={pending}>
          {pending ? 'Connexion…' : 'Se connecter'}
        </button>
        <a href="index.html">← Retour au site public</a>
      </form>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tableau de bord
// ---------------------------------------------------------------------------
function Dashboard() {
  const [stats, setStats] = useState<Stats>({ announcements: 0, messages: 0, unreadMessages: 0 })
  const [recent, setRecent] = useState<Announcement[]>([])

  useEffect(() => {
    void Promise.all([api.stats(), api.adminAnnouncements({ pageSize: 5 })])
      .then(([values, list]) => {
        setStats(values)
        setRecent(list.data)
      })
      .catch(() => undefined)
  }, [])

  return (
    <>
      <h1>Tableau de bord</h1>
      <p className="muted">Vue d’ensemble de votre établissement.</p>
      <div className="stats-grid">
        <div className="stat-card">
          <span>Publications</span>
          <strong>{stats.announcements}</strong>
        </div>
        <div className="stat-card">
          <span>Messages</span>
          <strong>{stats.messages}</strong>
        </div>
        <div className="stat-card">
          <span>Messages non lus</span>
          <strong>{stats.unreadMessages}</strong>
        </div>
      </div>
      <section className="panel">
        <h2>Dernières publications</h2>
        {recent.length === 0 ? (
          <p className="muted">Aucune publication.</p>
        ) : (
          <ul className="item-list">
            {recent.map((item) => (
              <li key={item.id}>
                <span>{item.title}</span>
                <small>{item.status === 'published' ? 'Publié' : item.status}</small>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}

// ---------------------------------------------------------------------------
// Messages de contact
// ---------------------------------------------------------------------------
function Contacts() {
  const [items, setItems] = useState<ContactMessage[]>([])

  const refresh = useCallback(async () => {
    try {
      setItems(await api.messages())
    } catch {
      // Le message d'erreur global de la page reste inchangé.
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const markRead = async (id: string) => {
    await api.markRead(id)
    await refresh()
  }

  return (
    <>
      <h1>Messages</h1>
      <p className="muted">Messages envoyés depuis le formulaire de contact du site.</p>
      <section className="panel">
        {items.length === 0 ? (
          <p className="muted">Aucun message.</p>
        ) : (
          <ul className="item-list">
            {items.map((item) => (
              <li key={item.id}>
                <div>
                  <strong>{item.name}</strong> <small>{item.email}</small>
                  <p>{item.subject} — {item.body}</p>
                  <small>{new Date(item.created_at).toLocaleString('fr-FR')}</small>
                </div>
                {!item.is_read && (
                  <button className="button small" type="button" onClick={() => void markRead(item.id)}>
                    Marquer lu
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}

// ---------------------------------------------------------------------------
// Élèves (lecture seule pour l'instant)
// ---------------------------------------------------------------------------
function Students() {
  const [items, setItems] = useState<Student[]>([])

  useEffect(() => {
    void api.students()
      .then(setItems)
      .catch(() => undefined)
  }, [])

  return (
    <>
      <h1>Élèves</h1>
      <p className="muted">Création, import CSV et affectation aux classes : phase 1 du plan de migration.</p>
      <section className="panel">
        {items.length === 0 ? (
          <p className="muted">Aucun élève enregistré.</p>
        ) : (
          <table className="admin-table">
            <thead>
              <tr><th>Nom</th><th>Matricule</th><th>Statut</th><th>Inscrit le</th></tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>{item.full_name}</td>
                  <td>{item.student_no ?? '—'}</td>
                  <td>{item.status}</td>
                  <td>{new Date(item.enrolled_at).toLocaleDateString('fr-FR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
