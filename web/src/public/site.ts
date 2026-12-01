import { config } from '../lib/config'
import './styles.css'

/**
 * Comportements dynamiques du site public conservé :
 * - envoi du formulaire de contact vers le Worker (ancien contact.php inexistant) ;
 * - lien de connexion vers la nouvelle administration.
 */

document.querySelectorAll<HTMLAnchorElement>('a[href="edsvp/"]').forEach((link) => {
  link.setAttribute('href', 'admin.html')
})

const form = document.querySelector<HTMLFormElement>('#contact-form')

if (form) {
  form.removeAttribute('action')

  // Champ piège invisible pour les bots.
  const honeypot = document.createElement('input')
  honeypot.type = 'text'
  honeypot.name = 'website'
  honeypot.tabIndex = -1
  honeypot.autocomplete = 'off'
  honeypot.style.cssText = 'position:absolute;left:-9999px;opacity:0'
  form.appendChild(honeypot)

  const messages = form.querySelector<HTMLElement>('.messages')

  const showMessage = (text: string, success: boolean) => {
    if (!messages) return
    messages.innerHTML = ''
    const alert = document.createElement('div')
    alert.className = `alert ${success ? 'alert-success' : 'alert-danger'}`
    alert.setAttribute('role', 'alert')
    alert.textContent = text
    messages.appendChild(alert)
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault()

    if (!config.apiConfigured) {
      showMessage('Le service de contact n’est pas encore configuré.', false)
      return
    }

    const submitButton = form.querySelector<HTMLButtonElement>('button[type="submit"]')
    if (submitButton) submitButton.disabled = true

    const values = new FormData(form)
    try {
      const response = await fetch(`${config.apiUrl}/api/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: values.get('name'),
          email: values.get('email'),
          subject: values.get('subject'),
          message: values.get('message'),
          website: values.get('website'),
        }),
      })

      const result = (await response.json()) as { error?: string }

      if (!response.ok) {
        showMessage(result.error || 'Envoi impossible.', false)
        return
      }

      showMessage('Merci ! Votre message a bien été transmis à l’école.', true)
      form.reset()
    } catch {
      showMessage('Connexion impossible. Réessayez dans un instant.', false)
    } finally {
      if (submitButton) submitButton.disabled = false
    }
  })
}
