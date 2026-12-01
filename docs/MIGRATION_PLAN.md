# Plan de migration — CodeIgniter/MySQL → D1/Workers/Pages

## Principe

L'ancienne base (dump `DB-backup_2022-11-22_14-42.sql`) contient **95 tables** imbriquées, souvent très liées
au code PHP (ex. `email_templates_details`, `permission_modules`, `qrcode_cache`).
Le choix retenu est de **repartir d'un modèle neuf** : plus simple, hébergé uniquement sur Cloudflare,
avec une API explicite dans le Worker. Les anciennes données ne sont pas importées ; ce document sert de
catalogue pour décider, module par module, ce qui sera réécrit.

## Regroupement des anciennes tables

| Domaine métier | Anciennes tables | Nouveau | Priorité |
| --- | --- | --- | --- |
| Établissement / paramètres | `branch`, `schoolyear`, `global_settings`, `theme_settings`, `email_config`, `sms_api`, `sms_credential`, `payment_config` | `schools` + colonne `settings` (JSON) | P0 ✅ |
| Comptes / rôles | `login_credential`, `roles`, `permission`, `permission_modules`, `staff_privileges`, `reset_password`, `staff` | `admins` + cookie signé dans le Worker | P0 ✅ |
| Site public | *(contenu codé en dur dans `index.html` / `actualite.html`)* | `announcements`, `events`, `contact_messages` | P0 ✅ |
| Élèves / classes | `student`, `student_category`, `enroll`, `class`, `section`, `sections_allocation`, `subject`, `subject_assign`, `teacher_allocation` | `students` (phase 1), `classes`, `subjects` à ajouter | P1 ⏳ |
| Présences | `student_attendance`, `staff_attendance`, `exam_attendance` | `attendance` (à concevoir) | P1 ⏳ |
| Notes / examens | `exam`, `exam_term`, `mark`, `grade`, `exam_hall`, `exam_mark_distribution`, `hall_allocation`, `timetable_exam` | `grades`, `exams`, `timetable` (à concevoir) | P2 ⏳ |
| Enseignants / paie | `staff_department`, `staff_designation`, `staff_bank_account`, `salary_template*`, `payslip*`, `payment_salary_stipend`, `payroll`, `advance_salary`, `leave_application`, `leave_category`, `award` | `teachers`, `payroll_*` (à concevoir) | P3 ⏳ |
| Frais / paiements | `fees_type`, `fees_group*`, `fee_allocation`, `fee_fine`, `fees_reminder`, `feespayment`, `fee_payment_history`, `transactions*`, `voucher_head`, `payment_types` | `fee_*` (à concevoir) | P3 ⏳ |
| Bibliothèque | `book`, `book_category`, `book_issues` | `books`, `book_loans` (à concevoir) | P3 ⏳ |
| Hébergement / transport | `hostel*`, `transport_vehicle`, `transport_route`, `transport_stoppage`, `transport_assign` | `hostels`, `transport_*` (à concevoir) | P3 ⏳ |
| Devoirs / cours en ligne | `homework*`, `live_class*`, `teacher_note`, `timetable_class` | `homework`, `live_classes`, `timetable` (à concevoir) | P3 ⏳ |
| Communication | `message*`, `bulk_sms_email`, `bulk_msg_category`, `sms_template*`, `email_templates*`, `event*` | `announcements`, `events`, `messages` | P2 ⏳ |
| Documents / divers | `attachments*`, `student_documents`, `staff_documents`, `custom_field*`, `languages`, `language_list`, `translations`, `qrcode_cache` | R2 + colonne `settings` (JSON) | P3 ⏳ |

## Phases

### Phase 0 — Fondations (✅ livré)

1. Schéma D1 neuf, avec `schools`, `admins`, `announcements`, `contact_messages`, `events`, `students`.
2. Worker Hono : routes publiques, routes admin, auth par cookie signé, upload R2, sitemap dynamique.
3. Stockage R2 des images avec service via `GET /media/*`.
4. Site public conservé, branché sur l'API pour les actualités et les articles.
5. Administration : connexion, tableau de bord, gestion complète des publications, messages, élèves.
6. Documentation de déploiement Cloudflare.

### Phase 1 — Scolaire de base (⏳ suivant)

- CRUD élèves / classes / matières dans l'admin.
- Saisie des présences et des notes avec vérification des droits dans le Worker.
- Vue parent : notes et présences de ses enfants.
- Import CSV (remplace `uploads/multi_student_sample.csv`).
- Tests automatisés des routes protégées (401/403) et de la visibilité des publications.

### Phase 2 — Communication & productivité

- Gestion de la galerie et des événements depuis l'admin (les tables existent déjà).
- Messagerie interne, devoirs, emploi du temps.
- Notifications email via un Worker + fournisseur SMTP/API.

### Phase 3 — Administrative

- Frais, paiements, bulletins (PDF généré dans un Worker).
- Paie, congés, documents.
- Bibliothèque, internat, transport.
- Traductions (i18n) et thèmes.

### Phase 4 — Fin de vie de l'ancien

- Arrêt du serveur PHP, redirection DNS vers Cloudflare.
- Archivage du dump et du code CodeIgniter (non supprimés).
- Monitoring Cloudflare + alertes sur `/api/health`.

## Règles de décision pour chaque module

1. **Est-ce un CRUD simple ?** → table D1 + routes dans le Worker avec requêtes préparées.
2. **Y a-t-il un secret ou une validation serveur ?** → toujours dans le Worker, jamais dans le front.
3. **Faut-il stocker un fichier ?** → R2 ; la base ne garde que le chemin relatif.
4. **La lecture est-elle publique ?** → clause de visibilité explicite dans la requête (`status`, dates).
5. **Faut-il publier plus tard ?** → comparer `scheduled_at` à la date courante dans D1, pas de cron.
6. **Le calcul est-il lourd ou transactionnel ?** → transaction D1 dans le Worker ; réévaluer si les
   volumes deviennent importants.
7. **Les données sont-elles sensibles ?** → vérification de la session admin dans le middleware avant
   toute lecture, et journalisation minimale.

## Risques

- **Perte de fonctionnalités** entre l'ancien et le nouveau : inventaire fait ci-dessus, à valider avec
  l'équipe pédagogique.
- **Données historiques non migrées** : décision actée (« repartir de zéro »), à confirmer avant la mise
  en production.
- **Photos non importées** : 365 Mo dans `New Folder`, à traiter avant la coupure DNS.
- **Conformité RGPD** (données d'élèves) : à revoir avec la direction (durées de rétention, droits d'accès).
- **Dépendance à un seul fournisseur** : assumée pour le coût ; les données restent exportables via
  `wrangler d1 export` et les objets R2 peuvent être copiés.
