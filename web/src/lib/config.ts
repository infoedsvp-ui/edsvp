/** Configuration injectée au build via les variables VITE_ (cf. web/.env.example). */

const rawApi = import.meta.env.VITE_API_URL as string | undefined
const apiUrl = (rawApi ?? '').replace(/\/$/, '')

export const config = {
  /** URL de base du Worker Cloudflare (API + images). */
  apiUrl,
  apiConfigured: Boolean(apiUrl && !apiUrl.includes('xxxx')),
}
