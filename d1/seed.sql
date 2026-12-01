-- Données de démonstration (sans données personnelles réelles).
-- Facultatif. À exécuter après schema.sql :
--   npx wrangler d1 execute edsvp --file=./d1/seed.sql

insert or ignore into schools (id, name, short_name, address, city, country, phone, email, settings)
values (
  '11111111-1111-1111-1111-111111111111',
  'Ecole Diocésaine Saint Vincent de Paul',
  'EDSVP',
  'Port-au-Prince, Haïti',
  'Port-au-Prince',
  'HT',
  '+509 47 26 57 77',
  'edsaintvincentdepaul@gmail.com',
  '{"theme":"default","language":"fr"}'
);

insert or ignore into announcements
  (id, school_id, title, slug, excerpt, content, category, status, published_at, is_published, featured)
values
  (
    '55555555-5555-5555-5555-555555555551',
    '11111111-1111-1111-1111-111111111111',
    'Fête de l’Immaculée Conception — 8 décembre 2023',
    'fete-immaculee-conception-2023',
    'La communalité de l’école a célébré la fête de l’Immaculée Conception.',
    '<p>Le 8 décembre, la fête de l’Immaculée Conception a été célébrée à l’église paroissiale Saint Vincent de Paul, après une neuvaine de prière animée par les élèves.</p>',
    'Vie scolaire',
    'published',
    '2023-12-08T09:00:00.000Z',
    1,
    1
  ),
  (
    '55555555-5555-5555-5555-555555555552',
    '11111111-1111-1111-1111-111111111111',
    'Rentrée scolaire 2025-2026',
    'rentree-scolaire-2025-2026',
    'Les inscriptions sont ouvertes pour la nouvelle année scolaire.',
    '<p>L’Ecole Diocésaine Saint Vincent de Paul accueille les nouveaux élèves. Les inscriptions se font au secrétariat.</p>',
    'Administration',
    'published',
    '2025-09-01T08:00:00.000Z',
    1,
    0
  );
