-- MyCollection: full database setup for a fresh Supabase project.
-- Paste all of this into Supabase > SQL Editor > New query, then click Run.
-- Creates tables and security rules only; no data.


-- ===== README step 3 =====
create table if not exists public.user_app_state (
  owner_user_id text not null,
  collection_key text not null,
  movies jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default timezone('utc', now()),
  primary key (owner_user_id, collection_key)
);

alter table public.user_app_state enable row level security;

create policy "users read own app state"
on public.user_app_state
for select
to authenticated
using ((auth.jwt() ->> 'sub') = owner_user_id);

create policy "users insert own app state"
on public.user_app_state
for insert
to authenticated
with check ((auth.jwt() ->> 'sub') = owner_user_id);

create policy "users update own app state"
on public.user_app_state
for update
to authenticated
using ((auth.jwt() ->> 'sub') = owner_user_id)
with check ((auth.jwt() ->> 'sub') = owner_user_id);


-- ===== README step 4 =====
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  auth0_id text not null unique,
  username text not null unique,
  avatar_url text,
  email text,
  enabled_collections text[] not null default array['bluray', 'games']::text[],
  created_at timestamptz not null default timezone('utc', now())
);

alter table public.profiles
  add column if not exists email text,
  add column if not exists enabled_collections text[] not null default array['bluray', 'games']::text[];

update public.profiles
set enabled_collections = array['bluray', 'games']::text[]
where enabled_collections is null or array_length(enabled_collections, 1) is null;

alter table public.profiles enable row level security;

create policy "authenticated users can read profiles"
on public.profiles
for select
to authenticated
using (true);

create policy "users insert own profile"
on public.profiles
for insert
to authenticated
with check ((auth.jwt() ->> 'sub') = auth0_id);

create policy "users update own profile"
on public.profiles
for update
to authenticated
using ((auth.jwt() ->> 'sub') = auth0_id)
with check ((auth.jwt() ->> 'sub') = auth0_id);

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default timezone('utc', now()),
  constraint friendships_unique_pair unique (requester_id, recipient_id),
  constraint friendships_no_self check (requester_id <> recipient_id)
);

alter table public.friendships enable row level security;

create policy "users read own friendships"
on public.friendships
for select
to authenticated
using (
  exists (
    select 1
    from public.profiles profile
    where profile.id = requester_id
      and profile.auth0_id = (auth.jwt() ->> 'sub')
  )
  or exists (
    select 1
    from public.profiles profile
    where profile.id = recipient_id
      and profile.auth0_id = (auth.jwt() ->> 'sub')
  )
);

create policy "users create friendship requests"
on public.friendships
for insert
to authenticated
with check (
  exists (
    select 1
    from public.profiles profile
    where profile.id = requester_id
      and profile.auth0_id = (auth.jwt() ->> 'sub')
  )
);

create policy "users update own friendships"
on public.friendships
for update
to authenticated
using (
  exists (
    select 1
    from public.profiles profile
    where profile.id = requester_id
      and profile.auth0_id = (auth.jwt() ->> 'sub')
  )
  or exists (
    select 1
    from public.profiles profile
    where profile.id = recipient_id
      and profile.auth0_id = (auth.jwt() ->> 'sub')
  )
)
with check (
  exists (
    select 1
    from public.profiles profile
    where profile.id = requester_id
      and profile.auth0_id = (auth.jwt() ->> 'sub')
  )
  or exists (
    select 1
    from public.profiles profile
    where profile.id = recipient_id
      and profile.auth0_id = (auth.jwt() ->> 'sub')
  )
);

create policy "users delete own friendships"
on public.friendships
for delete
to authenticated
using (
  exists (
    select 1
    from public.profiles profile
    where profile.id = requester_id
      and profile.auth0_id = (auth.jwt() ->> 'sub')
  )
  or exists (
    select 1
    from public.profiles profile
    where profile.id = recipient_id
      and profile.auth0_id = (auth.jwt() ->> 'sub')
  )
);


-- ===== README step 5 =====
drop policy if exists "accepted friends can read app state" on public.user_app_state;

create policy "accepted friends can read app state"
on public.user_app_state
for select
to authenticated
using (
  exists (
    select 1
    from public.profiles owner_profile
    join public.profiles viewer_profile
      on viewer_profile.auth0_id = (auth.jwt() ->> 'sub')
    join public.friendships friendship
      on friendship.status = 'accepted'
     and (
       (friendship.requester_id = owner_profile.id and friendship.recipient_id = viewer_profile.id)
       or
       (friendship.recipient_id = owner_profile.id and friendship.requester_id = viewer_profile.id)
     )
    where owner_profile.auth0_id = public.user_app_state.owner_user_id
  )
);


-- ===== README step 6 =====
create table if not exists public.feature_suggestions (
  id uuid primary key default gen_random_uuid(),
  auth0_id text not null,
  profile_id uuid references public.profiles(id) on delete set null,
  title text not null check (char_length(trim(title)) >= 3),
  body text not null check (char_length(trim(body)) >= 10),
  status text not null default 'new' check (status in ('new', 'reviewing', 'planned', 'done', 'dismissed')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  reviewed_by_auth0_id text
);

alter table public.feature_suggestions enable row level security;

drop policy if exists "users or admins read suggestions" on public.feature_suggestions;
drop policy if exists "users submit own suggestions" on public.feature_suggestions;
drop policy if exists "admins update suggestions" on public.feature_suggestions;

create policy "users or admins read suggestions"
on public.feature_suggestions
for select
to authenticated
using (
  auth0_id = (auth.jwt() ->> 'sub')
  or coalesce((auth.jwt() -> 'https://mycollection.uk/roles') ? 'admin', false)
);

create policy "users submit own suggestions"
on public.feature_suggestions
for insert
to authenticated
with check (
  auth0_id = (auth.jwt() ->> 'sub')
  and (
    profile_id is null
    or exists (
      select 1
      from public.profiles profile
      where profile.id = public.feature_suggestions.profile_id
        and profile.auth0_id = public.feature_suggestions.auth0_id
    )
  )
);

create policy "admins update suggestions"
on public.feature_suggestions
for update
to authenticated
using (coalesce((auth.jwt() -> 'https://mycollection.uk/roles') ? 'admin', false))
with check (coalesce((auth.jwt() -> 'https://mycollection.uk/roles') ? 'admin', false));

create table if not exists public.feature_suggestion_messages (
  id uuid primary key default gen_random_uuid(),
  suggestion_id uuid not null references public.feature_suggestions(id) on delete cascade,
  author_auth0_id text not null,
  author_profile_id uuid references public.profiles(id) on delete set null,
  body text not null check (char_length(trim(body)) >= 1),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists feature_suggestion_messages_suggestion_created_at_idx
  on public.feature_suggestion_messages(suggestion_id, created_at);

alter table public.feature_suggestion_messages enable row level security;

drop policy if exists "participants or admins read suggestion messages" on public.feature_suggestion_messages;
drop policy if exists "participants or admins add suggestion messages" on public.feature_suggestion_messages;

create policy "participants or admins read suggestion messages"
on public.feature_suggestion_messages
for select
to authenticated
using (
  coalesce((auth.jwt() -> 'https://mycollection.uk/roles') ? 'admin', false)
  or exists (
    select 1
    from public.feature_suggestions suggestion
    where suggestion.id = public.feature_suggestion_messages.suggestion_id
      and suggestion.auth0_id = (auth.jwt() ->> 'sub')
  )
);

create policy "participants or admins add suggestion messages"
on public.feature_suggestion_messages
for insert
to authenticated
with check (
  author_auth0_id = (auth.jwt() ->> 'sub')
  and (
    coalesce((auth.jwt() -> 'https://mycollection.uk/roles') ? 'admin', false)
    or exists (
      select 1
      from public.feature_suggestions suggestion
      where suggestion.id = public.feature_suggestion_messages.suggestion_id
        and suggestion.auth0_id = (auth.jwt() ->> 'sub')
    )
  )
  and (
    author_profile_id is null
    or exists (
      select 1
      from public.profiles profile
      where profile.id = public.feature_suggestion_messages.author_profile_id
        and profile.auth0_id = public.feature_suggestion_messages.author_auth0_id
    )
  )
);

create table if not exists public.friend_messages (
  id uuid primary key default gen_random_uuid(),
  friendship_id uuid not null references public.friendships(id) on delete cascade,
  sender_profile_id uuid not null references public.profiles(id) on delete cascade,
  recipient_profile_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(trim(body)) >= 1),
  created_at timestamptz not null default timezone('utc', now()),
  read_at timestamptz
);

create index if not exists friend_messages_friendship_created_at_idx
  on public.friend_messages(friendship_id, created_at);

create index if not exists friend_messages_recipient_unread_idx
  on public.friend_messages(recipient_profile_id, read_at, created_at);

alter table public.friend_messages enable row level security;

drop policy if exists "friends read messages" on public.friend_messages;
drop policy if exists "friends send messages" on public.friend_messages;
drop policy if exists "recipients mark messages as read" on public.friend_messages;

create policy "friends read messages"
on public.friend_messages
for select
to authenticated
using (
  exists (
    select 1
    from public.profiles me
    join public.friendships friendship
      on friendship.id = public.friend_messages.friendship_id
     and friendship.status = 'accepted'
    where me.auth0_id = (auth.jwt() ->> 'sub')
      and me.id in (public.friend_messages.sender_profile_id, public.friend_messages.recipient_profile_id)
      and me.id in (friendship.requester_id, friendship.recipient_id)
  )
);

create policy "friends send messages"
on public.friend_messages
for insert
to authenticated
with check (
  exists (
    select 1
    from public.profiles me
    join public.friendships friendship
      on friendship.id = public.friend_messages.friendship_id
     and friendship.status = 'accepted'
    where me.auth0_id = (auth.jwt() ->> 'sub')
      and me.id = public.friend_messages.sender_profile_id
      and me.id in (friendship.requester_id, friendship.recipient_id)
      and public.friend_messages.recipient_profile_id in (friendship.requester_id, friendship.recipient_id)
      and public.friend_messages.recipient_profile_id <> public.friend_messages.sender_profile_id
  )
);

create policy "recipients mark messages as read"
on public.friend_messages
for update
to authenticated
using (
  exists (
    select 1
    from public.profiles me
    where me.auth0_id = (auth.jwt() ->> 'sub')
      and me.id = public.friend_messages.recipient_profile_id
  )
)
with check (
  exists (
    select 1
    from public.profiles me
    where me.auth0_id = (auth.jwt() ->> 'sub')
      and me.id = public.friend_messages.recipient_profile_id
  )
);


-- ===== README step 9 =====
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update
set public = excluded.public;

drop policy if exists "authenticated users can read avatars" on storage.objects;
drop policy if exists "users upload own avatar" on storage.objects;
drop policy if exists "users update own avatar" on storage.objects;
drop policy if exists "users delete own avatar" on storage.objects;

create policy "authenticated users can read avatars"
on storage.objects
for select
to authenticated
using (bucket_id = 'avatars');

create policy "users upload own avatar"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = translate(trim(trailing '=' from encode(convert_to(auth.jwt() ->> 'sub', 'utf8'), 'base64')), '+/', '-_')
);

create policy "users update own avatar"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = translate(trim(trailing '=' from encode(convert_to(auth.jwt() ->> 'sub', 'utf8'), 'base64')), '+/', '-_')
)
with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = translate(trim(trailing '=' from encode(convert_to(auth.jwt() ->> 'sub', 'utf8'), 'base64')), '+/', '-_')
);

create policy "users delete own avatar"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = translate(trim(trailing '=' from encode(convert_to(auth.jwt() ->> 'sub', 'utf8'), 'base64')), '+/', '-_')
);


-- ===== CD catalogue =====
-- ── 1. TABLES ─────────────────────────────────────────────────

-- Owned top albums
CREATE TABLE IF NOT EXISTS cd_albums (
  id             BIGSERIAL PRIMARY KEY,
  user_id        TEXT      NOT NULL,
  seq_num        INTEGER,
  release_date   DATE,
  artist         TEXT      NOT NULL,
  year           INTEGER,
  title          TEXT      NOT NULL,
  publisher      TEXT,
  allmusic_rating NUMERIC(3,1),
  album_pick     BOOLEAN   DEFAULT FALSE,
  is_5star       BOOLEAN   DEFAULT FALSE,
  is_4half_star  BOOLEAN   DEFAULT FALSE,
  rs_tier        TEXT      CHECK (rs_tier IN ('top-50','51-100','101-250','251-500')),
  rs_top500      BOOLEAN,
  notes          TEXT,
  tags           TEXT[]    DEFAULT '{}',
  created_at     TIMESTAMPTZ DEFAULT now(),
  updated_at     TIMESTAMPTZ DEFAULT now()
);

-- Compilations
CREATE TABLE IF NOT EXISTS cd_compilations (
  id             BIGSERIAL PRIMARY KEY,
  user_id        TEXT      NOT NULL,
  seq_num        INTEGER,
  release_date   DATE,
  artist         TEXT      NOT NULL,
  year           INTEGER,
  title          TEXT      NOT NULL,
  publisher      TEXT,
  allmusic_rating NUMERIC(3,1),
  album_pick     BOOLEAN   DEFAULT FALSE,
  is_5star       BOOLEAN   DEFAULT FALSE,
  is_4half_star  BOOLEAN   DEFAULT FALSE,
  notes          TEXT,
  tags           TEXT[]    DEFAULT '{}',
  created_at     TIMESTAMPTZ DEFAULT now(),
  updated_at     TIMESTAMPTZ DEFAULT now()
);

-- Wishlist (albums to acquire)
CREATE TABLE IF NOT EXISTS cd_wishlist (
  id             BIGSERIAL PRIMARY KEY,
  user_id        TEXT      NOT NULL,
  release_date   DATE,
  artist         TEXT      NOT NULL,
  year           INTEGER,
  title          TEXT      NOT NULL,
  publisher      TEXT,
  allmusic_rating NUMERIC(3,1),
  album_pick     BOOLEAN   DEFAULT FALSE,
  is_5star       BOOLEAN   DEFAULT FALSE,
  is_4half_star  BOOLEAN   DEFAULT FALSE,
  is_4star       BOOLEAN   DEFAULT FALSE,
  rs_tier        TEXT      CHECK (rs_tier IN ('top-50','51-100','101-250','251-500')),
  rs_top500      BOOLEAN,
  notes          TEXT,
  tags           TEXT[]    DEFAULT '{}',
  created_at     TIMESTAMPTZ DEFAULT now(),
  updated_at     TIMESTAMPTZ DEFAULT now()
);

-- Rolling Stone 500 Greatest Albums — 2012 edition
CREATE TABLE IF NOT EXISTS cd_rs_2012 (
  id         BIGSERIAL PRIMARY KEY,
  user_id    TEXT    NOT NULL,
  rs_rank    INTEGER NOT NULL,
  entry_text TEXT    NOT NULL,
  owned      BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Rolling Stone 500 Greatest Albums — 2020 edition
CREATE TABLE IF NOT EXISTS cd_rs_2020 (
  id         BIGSERIAL PRIMARY KEY,
  user_id    TEXT    NOT NULL,
  rs_rank    INTEGER NOT NULL,
  entry_text TEXT    NOT NULL,
  owned      BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ── 2. INDEXES ────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS cd_albums_user_id       ON cd_albums       (user_id);
CREATE INDEX IF NOT EXISTS cd_compilations_user_id ON cd_compilations  (user_id);
CREATE INDEX IF NOT EXISTS cd_wishlist_user_id     ON cd_wishlist      (user_id);
CREATE INDEX IF NOT EXISTS cd_rs_2012_user_id      ON cd_rs_2012       (user_id);
CREATE INDEX IF NOT EXISTS cd_rs_2020_user_id      ON cd_rs_2020       (user_id);

-- ── 3. ROW-LEVEL SECURITY ─────────────────────────────────────

ALTER TABLE cd_albums       ENABLE ROW LEVEL SECURITY;
ALTER TABLE cd_compilations ENABLE ROW LEVEL SECURITY;
ALTER TABLE cd_wishlist     ENABLE ROW LEVEL SECURITY;
ALTER TABLE cd_rs_2012      ENABLE ROW LEVEL SECURITY;
ALTER TABLE cd_rs_2020      ENABLE ROW LEVEL SECURITY;

-- Owner can read/write their own rows (matches existing user_app_state policy pattern)
CREATE POLICY cd_albums_select       ON cd_albums       FOR SELECT USING     ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_albums_insert       ON cd_albums       FOR INSERT WITH CHECK ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_albums_update       ON cd_albums       FOR UPDATE USING     ((auth.jwt() ->> 'sub'::text) = user_id) WITH CHECK ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_albums_delete       ON cd_albums       FOR DELETE USING     ((auth.jwt() ->> 'sub'::text) = user_id);

CREATE POLICY cd_compilations_select ON cd_compilations FOR SELECT USING     ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_compilations_insert ON cd_compilations FOR INSERT WITH CHECK ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_compilations_update ON cd_compilations FOR UPDATE USING     ((auth.jwt() ->> 'sub'::text) = user_id) WITH CHECK ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_compilations_delete ON cd_compilations FOR DELETE USING     ((auth.jwt() ->> 'sub'::text) = user_id);

CREATE POLICY cd_wishlist_select     ON cd_wishlist     FOR SELECT USING     ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_wishlist_insert     ON cd_wishlist     FOR INSERT WITH CHECK ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_wishlist_update     ON cd_wishlist     FOR UPDATE USING     ((auth.jwt() ->> 'sub'::text) = user_id) WITH CHECK ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_wishlist_delete     ON cd_wishlist     FOR DELETE USING     ((auth.jwt() ->> 'sub'::text) = user_id);

CREATE POLICY cd_rs_2012_select      ON cd_rs_2012      FOR SELECT USING     ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_rs_2012_insert      ON cd_rs_2012      FOR INSERT WITH CHECK ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_rs_2012_update      ON cd_rs_2012      FOR UPDATE USING     ((auth.jwt() ->> 'sub'::text) = user_id) WITH CHECK ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_rs_2012_delete      ON cd_rs_2012      FOR DELETE USING     ((auth.jwt() ->> 'sub'::text) = user_id);

CREATE POLICY cd_rs_2020_select      ON cd_rs_2020      FOR SELECT USING     ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_rs_2020_insert      ON cd_rs_2020      FOR INSERT WITH CHECK ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_rs_2020_update      ON cd_rs_2020      FOR UPDATE USING     ((auth.jwt() ->> 'sub'::text) = user_id) WITH CHECK ((auth.jwt() ->> 'sub'::text) = user_id);
CREATE POLICY cd_rs_2020_delete      ON cd_rs_2020      FOR DELETE USING     ((auth.jwt() ->> 'sub'::text) = user_id);


-- ===== Film diary =====
-- 1. Create the table (user_id is text to match Auth0 sub format used across all app tables)
CREATE TABLE IF NOT EXISTS diary_entries (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        text        NOT NULL,
  name           text        NOT NULL,
  year           integer,
  watched_date   date,
  rating         numeric(3,1),
  rewatch        boolean     NOT NULL DEFAULT false,
  platform       text,
  tags           text[]      NOT NULL DEFAULT '{}',
  letterboxd_uri text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- 2. Enable RLS
ALTER TABLE diary_entries ENABLE ROW LEVEL SECURITY;

-- 3. RLS policies (drop first in case they already exist)
DROP POLICY IF EXISTS "diary_select_own" ON diary_entries;

CREATE POLICY "diary_select_own"
  ON diary_entries FOR SELECT
  USING ((auth.jwt() ->> 'sub') = user_id);

-- 4. Index for fast user lookups
CREATE INDEX IF NOT EXISTS diary_entries_user_id_idx ON diary_entries(user_id);

-- ===== Platinum log =====
CREATE TABLE IF NOT EXISTS plat_log (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    text        NOT NULL,
  no         integer     NOT NULL,
  date       text        NOT NULL,
  title      text        NOT NULL,
  source     text        NOT NULL DEFAULT 'PS5',
  coop       text        NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE plat_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "plat_log_select_own" ON plat_log;
DROP POLICY IF EXISTS "plat_log_insert_own" ON plat_log;
DROP POLICY IF EXISTS "plat_log_delete_own" ON plat_log;

CREATE POLICY "plat_log_select_own" ON plat_log FOR SELECT USING ((auth.jwt() ->> 'sub') = user_id);
CREATE POLICY "plat_log_insert_own" ON plat_log FOR INSERT WITH CHECK ((auth.jwt() ->> 'sub') = user_id);
CREATE POLICY "plat_log_delete_own" ON plat_log FOR DELETE USING ((auth.jwt() ->> 'sub') = user_id);

CREATE INDEX IF NOT EXISTS plat_log_user_id_idx ON plat_log(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS plat_log_user_no_idx ON plat_log(user_id, no);

-- ===== PSN sync =====
-- PSN sync config table
-- Run in Supabase SQL Editor BEFORE deploying the psn-sync edge function

CREATE TABLE IF NOT EXISTS psn_config (
  user_id          text        PRIMARY KEY,
  access_token     text        NOT NULL DEFAULT '',
  refresh_token    text        NOT NULL DEFAULT '',
  token_expires_at timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE psn_config ENABLE ROW LEVEL SECURITY;

-- Allow users to see if their own config exists (access_token is not returned by default
-- because the client only ever selects 'user_id, updated_at' — the full columns are
-- only read by the edge function via the service role key).
DROP POLICY IF EXISTS "psn_config_select_own" ON psn_config;
CREATE POLICY "psn_config_select_own" ON psn_config
  FOR SELECT USING ((auth.jwt() ->> 'sub') = user_id);

-- INSERT / UPDATE / DELETE are only done by the edge function via service role.
-- No direct client policies needed for those operations.

