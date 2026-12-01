# EDSVP Next — stack 100 % Cloudflare

Migration de l'ancien site (HTML statique + CodeIgniter 3/MySQL) vers une plateforme **full serverless**
hébergée uniquement chez Cloudflare :

- **D1** (SQLite) : données, publications, messages, élèves.
- **R2** : images téléversées depuis l'administration.
- **Workers** : API, authentification, validation, sitemap dynamique.
- **Pages** : site public + administration React.

Plus de PHP, plus de base externe, plus de service d'authentification tiers.

> ⚠️ Le code est **prêt à être branché** : aucun compte Cloudflare n'est encore configuré.
> Les identifiants se mettent dans `.env`, `web/.env` et `worker/wrangler.toml`
> (voir [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).
> L'ancien projet reste intact dans `../EDSVP 2024/`.

## État d'avancement

| Bloc | État |
| --- | --- |
| Schéma D1 neuf, multi-établissements | ✅ `d1/schema.sql` |
| Données de démonstration (établissement + 2 articles) | ✅ `d1/seed.sql` |
| API Worker : lectures publiques, CRUD admin, contact, événements | ✅ `worker/src/index.ts` |
| Authentification admin (cookie signé, sans service externe) | ✅ |
| Téléversement et service d'images via R2 | ✅ |
| Sitemap dynamique `/sitemap.xml` | ✅ |
| Site public (design d'origine conservé + actualités dynamiques) | ✅ `web/index.html`, `web/actualite.html` |
| Page article `/actualite/<slug>` + SEO (meta, Open Graph, JSON-LD) | ✅ `web/article.html` |
| Liste : recherche, catégorie, année, « Voir plus » | ✅ `web/src/public/news.ts` |
| Administration : connexion, tableau de bord, publications, messages, élèves | ✅ `web/admin.html` |
| Éditeur riche TipTap + images + aperçu | ✅ `web/src/admin/` |
| Réécriture des 40+ modules métier (notes, présences, frais…) | ⏳ Voir [docs/MIGRATION_PLAN.md](docs/MIGRATION_PLAN.md) |
| Import des photos (365 Mo dans `New Folder`) vers R2 | ⏳ Voir `scripts/copy-assets.ps1` |

## Arborescence

```
edsvp-next/
├── d1/                       # schéma et données de démonstration D1
├── docs/                     # architecture, migration, déploiement
├── scripts/                  # copie des assets de l'ancien site
├── worker/                   # API Cloudflare Workers (Hono + TypeScript)
│   ├── scripts/create-admin.mjs
│   └── wrangler.toml.example
└── web/                      # site public + admin (Vite + TypeScript + React)
    └── public/               # assets d'origine (css, js, img, galerie)
```

## Démarrage en local

```powershell
# 1. Dépendances
cd web; npm install; cd ..
cd worker; npm install; cd ..

# 2. Copier les assets de l'ancien site (css/js/img/galerie)
.\scripts\copy-assets.ps1

# 3. Configuration
cp .env.example .env
cp web\.env.example web\.env
cp worker\wrangler.toml.example worker\wrangler.toml
```

Dans `worker/wrangler.toml`, remplacer `database_id` par un UUID valide (un UUID factice suffit
pour le local ; l'ID réel sera fourni par `wrangler d1 create`). Dans `web/.env`, mettre :

```env
VITE_API_URL=http://localhost:8787
```

```powershell
# 4. Base locale + premier admin
cd worker
npx wrangler d1 execute edsvp --file=../d1/schema.sql --local
npx wrangler d1 execute edsvp --file=../d1/seed.sql --local
node scripts/create-admin.mjs admin@ecole-edsvp.ht 'MotDePasseLongEtUnique'
npx wrangler d1 execute edsvp --file=./admin.sql --local
npx wrangler dev
```

Dans un second terminal :

```powershell
cd web
npm run dev
```

`worker/admin.sql` contient le hash du mot de passe : ne pas le versionner, le supprimer après exécution.

## Déploiement production (résumé)

```powershell
npx wrangler login
npx wrangler d1 create edsvp
npx wrangler r2 bucket create edsvp-media
# copier l'ID D1 dans worker/wrangler.toml, puis :
cd worker
npx wrangler secret put SESSION_SECRET
npx wrangler d1 execute edsvp --file=../d1/schema.sql --remote
npx wrangler d1 execute edsvp --file=../d1/seed.sql --remote
node scripts/create-admin.mjs admin@ecole-edsvp.ht 'MotDePasseLongEtUnique'
npx wrangler d1 execute edsvp --file=./admin.sql --remote
npx wrangler deploy
cd ../web
# VITE_API_URL=https://edsvp-api.<compte>.workers.dev dans web/.env
npm run build
npx wrangler pages deploy dist --project-name=edsvp-site
```

La procédure complète (domaines, CORS, routage du sitemap, vérifications) est dans
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Publications (le site n'est plus statique)

Depuis **Administration → Publications**, un admin peut :

1. Créer une publication et rédiger son contenu avec l'éditeur (titres, listes, liens, images).
2. Joindre une image de couverture ; les fichiers sont envoyés dans le bucket R2 `edsvp-media`.
3. Choisir le statut : **Brouillon** (invisible), **Planifié** (date/heure), **Publié**, **Archivé**.
4. Voir un aperçu avant de publier, puis modifier ou dépublier à tout moment.

Côté public :

- chaque article a sa propre URL `/actualite/<slug>` (ex. `/actualite/neuvaine-2026`) ;
- la page `actualite.html` propose recherche, filtres par catégorie/année et bouton « Voir plus » ;
- une publication planifiée devient visible automatiquement à l'heure dite : le Worker compare
  `scheduled_at` à l'heure courante dans sa requête D1, sans tâche planifiée ;
- les métadonnées SEO, le partage social et le sitemap suivent chaque article.

## Coût

L'objectif est de rester dans les offres gratuites Cloudflare. À titre indicatif (limites susceptibles
d'évoluer) :

| Service | Quota gratuit typique | Usage EDSVP |
| --- | --- | --- |
| Workers | 100 000 requêtes/jour | API + images + sitemap |
| D1 | 5 Go de stockage, 5 M lignes lues/jour | publications, messages, élèves |
| R2 | 10 Go-mois de stockage, opérations incluses | images et futures galeries |
| Pages | builds et bande passante généreux | site public + admin |

Aucun trafic sortant facturé depuis R2 vers Cloudflare, aucun abonnement mensuel à prévoir tant que ces
plafonds sont respectés. Vérifier le dashboard Cloudflare après mise en production.

## Sécurité

- Mots de passe hachés **PBKDF2-SHA256 (100 000 itérations)**, générés localement.
- Session dans un cookie **HttpOnly**, signé en **HMAC-SHA256**, valable 8 h ; `SameSite=None` uniquement
  quand Pages et le Worker sont sur des domaines différents.
- Origines CORS explicitement autorisées via `ALLOWED_ORIGIN` ; requêtes D1 préparées (pas de concaténer
  de valeurs utilisateur dans le SQL).
- Images validées (JPEG/PNG/WebP, 5 Mo max) ; HTML des articles nettoyé avec DOMPurify avant affichage.
- Aucun secret (`SESSION_SECRET`, mot de passe admin) présent dans le code ou versionné.

## Correspondance ancien → nouveau

| Ancien | Nouveau |
| --- | --- |
| MySQL `edsvpcom_edsvp` (95 tables) | D1 SQLite (schéma neuf, 6 tables pour la phase 1) |
| `login_credential`, `roles`, `permission` | table `admins` + cookie signé dans le Worker |
| `student`, `staff`, `parent` | `students`, `admins` (roles à étendre) |
| `class`, `section`, `schoolyear`, `subject` | à réintroduire selon le plan de migration |
| `attachments`, `uploads/` | R2 (`news/<uuid>.<ext>`) |
| Contrôleurs CodeIgniter | routes Hono dans le Worker |
| Hébergement PHP | Cloudflare Pages |
| `contact.php` | `POST /api/contact` → table `contact_messages` |

Le détail des 95 tables et le plan par phases sont dans [docs/MIGRATION_PLAN.md](docs/MIGRATION_PLAN.md).
