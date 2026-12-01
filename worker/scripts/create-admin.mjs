/*
 * Génère admin.sql avec le compte admin et son mot de passe haché (PBKDF2).
 * Le mot de passe en clair n'est jamais écrit dans le fichier ni envoyé sur le réseau.
 *
 * Usage (depuis le dossier worker/) :
 *   node scripts/create-admin.mjs admin@ecole-edsvp.ht 'MotDePasseSolide'
 *   npx wrangler d1 execute edsvp --file=./admin.sql --remote
 * Ajouter --local pour une base de développement.
 */
import { webcrypto } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const email = process.argv[2]
const password = process.argv[3]

if (!email || !password) {
  console.error('Usage: node scripts/create-admin.mjs <email> <mot-de-passe>')
  process.exit(1)
}
if (password.length < 12) {
  console.error('Le mot de passe doit contenir au moins 12 caractères.')
  process.exit(1)
}

const subtle = globalThis.crypto?.subtle ?? webcrypto.subtle
const salt = webcrypto.getRandomValues(new Uint8Array(16))
const key = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
  'deriveBits',
])
const bits = await subtle.deriveBits(
  { name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' },
  key,
  256,
)
// base64url : même encodage que le Worker (toBase64Url).
const b64 = (buffer) => Buffer.from(buffer).toString('base64url')
const hash = `pbkdf2$100000$${b64(salt)}$${b64(new Uint8Array(bits))}`
const sqlQuote = (value) => `'${String(value).replace(/'/g, "''")}'`

const id = webcrypto.randomUUID()
const schoolId = '11111111-1111-1111-1111-111111111111'

const sql =
  `-- Compte admin pour ${email}\n` +
  `-- Généré le ${new Date().toISOString()}. Supprimer admin.sql après exécution.\n` +
  `insert into admins (id, email, full_name, password_hash, role, school_id)\n` +
  `values (${sqlQuote(id)}, ${sqlQuote(email)}, ${sqlQuote('Administrateur EDSVP')}, ` +
  `${sqlQuote(hash)}, 'admin', ${sqlQuote(schoolId)});\n`

const output = new URL('../admin.sql', import.meta.url)
writeFileSync(output, sql, { encoding: 'utf8', mode: 0o600 })

console.log(`Fichier généré : ${fileURLToPath(output)}`)
console.log('Exécuter depuis worker/ :')
console.log('  npx wrangler d1 execute edsvp --file=./admin.sql --remote')
console.log('Puis supprimer worker/admin.sql.')
