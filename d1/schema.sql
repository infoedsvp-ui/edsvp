-- =====================================================================
-- EDSVP Next — Schéma D1 (SQLite sur Cloudflare)
-- Remplace les migrations Supabase/Postgres, conservées dans supabase/
-- à titre de référence. À exécuter avec :
--   npx wrangler d1 execute edsvp --file=./d1/schema.sql
-- =====================================================================

create table if not exists schools (
  id          text primary key,
  name        text not null,
  short_name  text,
  address     text,
  city        text,
  country     text not null default 'HT',
  phone       text,
  email       text,
  website     text,
  logo_url    text,
  settings    text not null default '{}',
  created_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Comptes de l'administration. Les mots de passe sont des hashes PBKDF2
-- générés par scripts/create-admin.mjs (jamais de mot de passe en clair).
create table if not exists admins (
  id            text primary key,
  email         text not null unique,
  full_name     text not null default '',
  password_hash text not null,
  role          text not null default 'admin' check (role in ('super_admin','admin')),
  school_id     text references schools(id) on delete set null,
  created_at    text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

create table if not exists announcements (
  id            text primary key,
  school_id     text references schools(id) on delete set null,
  author_id     text references admins(id) on delete set null,
  title         text not null,
  slug          text not null unique,
  excerpt       text,
  content       text,
  cover_url     text,
  category      text,
  featured      integer not null default 0,
  view_count    integer not null default 0,
  status        text not null default 'draft'
                check (status in ('draft','scheduled','published','archived')),
  scheduled_at  text,
  published_at  text,
  is_published  integer not null default 0,
  created_at    text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
create index if not exists announcements_status_idx on announcements(status, published_at desc);
create index if not exists announcements_category_idx on announcements(category);

create table if not exists contact_messages (
  id          text primary key,
  school_id   text references schools(id) on delete set null,
  name        text not null,
  email       text not null,
  subject     text,
  body        text not null,
  is_read     integer not null default 0,
  created_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

create table if not exists events (
  id          text primary key,
  school_id   text references schools(id) on delete set null,
  title       text not null,
  description text,
  location    text,
  starts_at   text not null,
  ends_at     text,
  is_published integer not null default 1,
  created_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

create table if not exists students (
  id          text primary key,
  school_id   text references schools(id) on delete set null,
  full_name   text not null,
  student_no  text,
  status      text not null default 'active',
  enrolled_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
