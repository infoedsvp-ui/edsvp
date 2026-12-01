import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import type { IncomingMessage, ServerResponse } from 'node:http'

/**
 * En développement et en preview, /actualite/<slug> doit servir article.html.
 * En production, la même règle est dans web/public/_redirects (Cloudflare Pages).
 */
function articleRewrite(): Plugin {
  const middleware = (
    req: IncomingMessage,
    _res: ServerResponse,
    next: () => void,
  ) => {
    const url = req.url || '/'
    const question = url.indexOf('?')
    const pathname = question === -1 ? url : url.slice(0, question)
    const query = question === -1 ? '' : url.slice(question + 1)

    if (/^\/actualite\/[^/]+\/?$/.test(pathname)) {
      const slug = decodeURIComponent(pathname.split('/').filter(Boolean).pop() || '')
      req.url = `/article.html?${query ? `${query}&` : ''}slug=${encodeURIComponent(slug)}`
    }
    next()
  }

  return {
    name: 'edsvp-article-rewrite',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
  }
}

export default defineConfig({
  plugins: [react(), articleRewrite()],
  build: {
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        actualite: fileURLToPath(new URL('./actualite.html', import.meta.url)),
        article: fileURLToPath(new URL('./article.html', import.meta.url)),
        admin: fileURLToPath(new URL('./admin.html', import.meta.url)),
      },
    },
  },
})
