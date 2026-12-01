# Architecture cible

## Vue d'ensemble

```
                         ┌──────────────────────────────┐
   Navigateur ──────────► │ Cloudflare Pages (CDN / TLS) │
                         │  • site public (statique)    │
                         │  • admin SPA (React)         │
                         └──────────────┬───────────────┘
                                        │ fetch /api/*, /media/*
                                        ▼
                         ┌──────────────────────────────┐
                         │ Cloudflare Worker (Hono)     │
                         │  • auth par cookie signé     │
                         │  • CRUD publications         │
                         │  • contact, élèves, événements│
                         │  • validation + anti-spam    │
                         │  • sitemap dynamique         │
                         └───────┬──────────────┬───────┘
                                 │              │
                    requêtes D1  │              │  objets
                                 ▼              ▼
                         ┌──────────────┐ ┌──────────────┐
                         │ D1 (SQLite)  │ │ R2 (objets)  │
                         │ tables +     │ │ images news/ │
                         │ visibilité   │ │ et galeries  │
                         └──────────────┘ └──────────────┘
```

## Pourquoi ce découpage ?

- **Un seul fournisseur** : réduction des comptes, des clés et des factures. D1, R2, Workers et Pages
  partagent le même dashboard Cloudflare et le même réseau edge.
- **Le front reste statique** : plus de serveur PHP à maintenir. Pages distribue le site depuis les
  datacenters Cloudflare avec TLS inclus.
- **Le Worker est le seul point d'écriture** : les accès admin, les uploads et le formulaire de contact
  passent par une API TypeScript validée, avec des requêtes SQL préparées.
- **Pas de tâche planifiée** : la visibilité d'un article planifié est calculée à la lecture avec
  `scheduled_at <= now()` (et `published_at <= now()`), directement dans la requête D1.
- **Pas d'egress facturé** : les images servies depuis R2 via le Worker restent sur le réseau Cloudflare.

## Flux principaux

### Lecture publique

1. `news.ts` appelle `GET /api/public/announcements` avec recherche, catégorie, année et pagination.
2. Le Worker construit une clause de visibilité commune :
   `status = 'published'` avec date passée, ou `status = 'scheduled'` avec `scheduled_at` écoulé.
3. D1 renvoie les lignes ; le Worker convertit les drapeaux `0/1` en booléens.
4. `cards.ts` affiche les cartes ; les liens pointent vers `/actualite/<slug>`.

### Écriture administration

1. `/admin.html` appelle `POST /api/auth/login`.
2. Le Worker vérifie le hash PBKDF2 stocké dans `admins` et signe un cookie HMAC-SHA256 de 8 h.
3. Chaque route `/api/admin/*` vérifie ce cookie avant d'accéder à D1 ou R2.
4. Les statues `draft`, `scheduled`, `published` et `archived` sont validés côté Worker avant insertion.

### Images

1. L'éditeur ou le formulaire de couverture envoie `POST /api/admin/uploads` (multipart).
2. Le Worker vérifie le type MIME (JPEG/PNG/WebP) et la taille (5 Mo max), puis écrit dans R2 sous
   `news/<uuid>.<ext>`.
3. La base ne stocke que le chemin. `mediaUrl()` côté front le transforme en
   `<API_URL>/media/news/<uuid>.<ext>`.
4. `GET /media/*` lit l'objet R2 et le sert avec un `Cache-Control` long.

## Sécurité

- **Mots de passe** : PBKDF2-SHA256, 100 000 itérations, sel aléatoire de 16 octets, générés localement
  par `worker/scripts/create-admin.mjs`.
- **Sessions** : cookie `HttpOnly`, signé HMAC-SHA256, `Secure` sur HTTPS, `SameSite=Lax` en same-domain
  et `SameSite=None` quand Pages et le Worker ont des origines distinctes.
- **CORS** : `ALLOWED_ORIGIN` est une origine exacte ; les cookies ne sont autorisés que si une origine
  est configurée (jamais de `*` avec `credentials: true`).
- **SQL** : toutes les valeurs passent par `.bind()` ; la clause de visibilité est centrée dans une
  seule fonction pour éviter les oublis.
- **Contenu** : le HTML de l'éditeur est nettoyé avec DOMPurify avant insertion dans la page article.
- **Secrets** : `SESSION_SECRET` est un secret Wrangler ; aucun secret n'est exposé dans le bundle Vite.

## Multi-établissements

Le schéma contient `schools.id`, et `admins.school_id` ainsi que les tables métier peuvent y être rattachées.
La phase 1 est mono-établissement (données de démonstration EDSVP). Le filtrage strict par établissement
et le rôle `super_admin` sans `school_id` seront ajoutés avec les modules de gestion scolaire.

## Choix techniques

| Couche | Technologie | Raison |
| --- | --- | --- |
| Base | D1 / SQLite | incluse dans Workers, suffisante pour le volume de l'école |
| Auth | cookie HMAC + PBKDF2 dans le Worker | gratuit, aucune dépendance externe |
| API | Hono sur Cloudflare Workers | TypeScript, léger, déployé en quelques secondes |
| Fichiers | R2 | pas de coût de sortie, stockage peu coûteux |
| Site public | HTML d'origine + TypeScript | conservation du design et du référencement |
| Admin | React + Vite + TipTap | productivité sur les écrans de gestion |
| DNS / CDN | Cloudflare Pages | TLS, cache, redirects et WAF |

## Limites connues de la phase 1

- Les 95 tables de l'ancienne base ne sont pas toutes reprises : voir le plan de migration.
- Aucune donnée historique n'est importée (décision : repartir de zéro).
- Les photos de `New Folder` (365 Mo) restent à transférer dans R2.
- Le calcul des moyennes/bulletins, la paie et les frais ne sont pas encore implémentés.
- D1 est une base SQLite : les transactions très lourdes ou les jointures massives devront être
  évaluées si elles apparaissent dans les phases suivantes.
