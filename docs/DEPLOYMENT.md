# Déploiement Cloudflare (pas à pas)

Aucun compte n'est encore configuré. Voici la procédure complète, dans l'ordre.

Noms utilisés ci-dessous (à adapter) :

| Ressource | Nom |
| --- | --- |
| Worker API | `edsvp-api` |
| Base D1 | `edsvp` |
| Bucket R2 | `edsvp-media` |
| Projet Pages | `edsvp-site` |
| Domaine public final | `https://edsvp-site.pages.dev` ou `https://edsvp.ht` |

## 0. Prérequis

```powershell
node --version   # 20 ou supérieur recommandé
cd "C:\Users\Ecole Diocésaine SVP\Desktop\Ecole\edsvp-next"
npx wrangler login
```

Le projet doit contenir `d1/schema.sql`, `d1/seed.sql` et `worker/wrangler.toml.example`.
L'ancien projet `../EDSVP 2024/` n'est pas modifié.

## 1. Créer D1 et R2

```powershell
npx wrangler d1 create edsvp
npx wrangler r2 bucket create edsvp-media
```

La commande D1 affiche un `database_id`. Copier le fichier de configuration puis le remplacer :

```powershell
cp worker\wrangler.toml.example worker\wrangler.toml
notepad worker\wrangler.toml
```

Vérifier dans `worker/wrangler.toml` :

- `database_id` = l'ID renvoyé par `wrangler d1 create` ;
- `bucket_name = "edsvp-media"` et `binding = "MEDIA"` ;
- `ALLOWED_ORIGIN` = l'URL exacte du site Pages (sans `/` final) ;
- `SITE_URL` = la même URL (utilisée par le sitemap) ;
- `CONTACT_SCHOOL_ID` = l'ID de l'établissement créé par `d1/seed.sql`.

## 2. Secret de session

Le secret sert à signer le cookie de session. Il ne doit **jamais** être écrit dans `wrangler.toml`.

```powershell
# Générer une valeur longue
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"

cd worker
npx wrangler secret put SESSION_SECRET
```

Coller la valeur générée quand Wrangler le demande. Si ce secret est changé plus tard, tous les
utilisateurs déjà connectés devront se reconnecter.

## 3. Appliquer le schéma et les données de démonstration

Toujours depuis `worker/` :

```powershell
npx wrangler d1 execute edsvp --file=../d1/schema.sql --remote
npx wrangler d1 execute edsvp --file=../d1/seed.sql --remote
```

`seed.sql` crée l'établissement EDSVP et deux publications d'exemple. Il doit être exécuté avant le
compte admin, car celui-ci référence cet établissement.

Pour une base locale pendant le développement, remplacer `--remote` par `--local`.

## 4. Créer le premier administrateur

```powershell
# tjs dans worker/
node scripts/create-admin.mjs admin@ecole-edsvp.ht 'MotDePasseLongEtUnique'
npx wrangler d1 execute edsvp --file=./admin.sql --remote
Remove-Item .\admin.sql
```

Le mot de passe en clair n'est pas écrit dans `admin.sql` : seul le hash PBKDF2 y figure. Le fichier est
ignoré par Git, mais supprimez-le quand même après exécution.

Un second admin peut être créé de la même manière. Le rôle `super_admin` (sans `school_id`) est prévu
pour une future gestion multi-établissements ; la phase 1 utilise le rôle `admin` lié à EDSVP.

## 5. Déployer le Worker

```powershell
cd worker
npm install
npm run typecheck
npx wrangler deploy
```

Wrangler affiche l'URL publique, par exemple `https://edsvp-api.<votre-compte>.workers.dev`.

Vérification :

```powershell
npx wrangler tail edsvp-api
```

Dans un navigateur : `https://edsvp-api.<votre-compte>.workers.dev/api/health` doit répondre `ok`.

## 6. Déployer le site public et l'administration

### Option A — deux domaines (le plus simple)

`VITE_API_URL` pointe vers l'URL `workers.dev` du Worker ; Pages reste sur `pages.dev`.
La variable doit être renseignée **au moment du build**.

Fichier `web/.env` :

```env
VITE_API_URL=https://edsvp-api.<votre-compte>.workers.dev
```

Déploiement manuel :

```powershell
cd web
npm install
npm run build
npx wrangler pages deploy dist --project-name=edsvp-site
```

Déploiement depuis Git (Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git) :

| Réglage | Valeur |
| --- | --- |
| Root directory | `web` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Variable `VITE_API_URL` | URL du Worker (`https://edsvp-api.<compte>.workers.dev`) |

Dans ce mode, `ALLOWED_ORIGIN` doit être `https://edsvp-site.pages.dev`. Le Worker renvoie alors un
cookie `SameSite=None; Secure`, nécessaire car Pages et le Worker sont sur des domaines différents.

### Option B — un seul domaine (recommandé en production)

Ajouter le domaine final à Pages, puis brancher le Worker sur les mêmes chemins :

1. Cloudflare Dashboard → Pages → `edsvp-site` → Custom domains → ajouter `edsvp.ht`.
2. Worker `edsvp-api` → Settings → Triggers → Routes → ajouter :

| Route | Worker |
| --- | --- |
| `edsvp.ht/api/*` | `edsvp-api` |
| `edsvp.ht/media/*` | `edsvp-api` |
| `edsvp.ht/sitemap.xml` | `edsvp-api` |

3. Dans `worker/wrangler.toml` : `ALLOWED_ORIGIN = "https://edsvp.ht"` et `SITE_URL = "https://edsvp.ht"`,
   puis `npx wrangler deploy`.
4. Dans `web/.env` : `VITE_API_URL=https://edsvp.ht`, puis rebuild et redéploiement de Pages.

Le cookie repasse en `SameSite=Lax` et il n'y a plus de CORS entre domaines distincts.

## 7. Sitemap, robots et redirects

- Le Worker sert `/sitemap.xml` avec les articles visibles. En option B, la route ci-dessus suffit.
- En option A, le `sitemap.xml` statique de `web/public/` reste en secours : remplacer
  `edsvp-site.pages.dev` par le domaine final dans `web/public/sitemap.xml` et `web/public/robots.txt`.
- Les URLs propres `/actualite/<slug>` sont gérées par `web/public/_redirects` :
  `/actualite/*  /article.html?slug=:splat  200`. Vérifier que ce fichier est bien présent dans
  `web/dist/` après le build.

## 8. Vérifications post-déploiement

- [ ] `GET https://<worker>/api/health` répond `ok`.
- [ ] La page d'accueil affiche les publications de `d1/seed.sql`.
- [ ] Connexion à `/admin.html` avec le compte créé à l'étape 4.
- [ ] Créer un brouillon : il n'apparaît pas sur le site public.
- [ ] Publier l'article : il apparaît dans `actualite.html` avec ses filtres.
- [ ] Planifier un article : il devient visible à l'heure choisie, sans cron.
- [ ] Ouvrir `/actualite/<slug>` : titre, contenu, image et meta SEO corrects.
- [ ] Téléverser une image depuis l'éditeur : elle s'affiche dans l'article et dans l'admin.
- [ ] `GET https://<domaine>/sitemap.xml` contient les URLs des articles publiés.
- [ ] Le formulaire de contact crée une ligne dans `contact_messages` (visible dans l'admin).
- [ ] Les éléments `img/`, `css/`, `galerie/` sont servis depuis Pages.
- [ ] L'ancien site reste accessible en secours pendant la période de test.

## 9. Résolution de problèmes fréquents

| Symptôme | Cause probable | Correctif |
| --- | --- | --- |
| Actualités vides | `VITE_API_URL` absent ou non rebuildé ; schéma D1 non appliqué | vérifier `web/.env`, relancer `npm run build`, exécuter `d1/schema.sql` |
| `401 Non authentifié` dans l'admin | `admin.sql` non exécuté ; `SESSION_SECRET` modifié ; cookie bloqué | recréer l'admin ; se reconnecter ; vérifier HTTPS et `SameSite` |
| CORS bloqué sur `/api/*` | `ALLOWED_ORIGIN` ne correspond pas exactement à l'origine Pages | mettre l'URL exacte, sans `/` final |
| `/actualite/<slug>` affiche l'accueil | `_redirects` absent de `dist/` | vérifier `web/dist/_redirects` après build |
| Image 404 | binding R2 `MEDIA` absent ou chemin `cover_url` incorrect | vérifier `wrangler.toml` et `GET /media/news/<fichier>` |
| Article planifié invisible après l'heure | `status` pas passé à `scheduled`, date invalide ou dans le futur | vérifier `scheduled_at` (ISO UTC) dans D1 |
| Sitemap statique au lieu du dynamique | route Worker absente | ajouter la route `/sitemap.xml` (option B) |
| `SESSION_SECRET non défini` | secret non positionné | `cd worker; npx wrangler secret put SESSION_SECRET` |
| Photos manquantes | assets non copiés | relancer `scripts/copy-assets.ps1` |
