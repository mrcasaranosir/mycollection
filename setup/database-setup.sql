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


-- ===== Extras that the live site had but the README didn't list =====
alter table public.user_app_state add column if not exists tag_colors jsonb default '{}'::jsonb;

drop policy if exists "users delete own suggestions" on public.feature_suggestions;
create policy "users delete own suggestions" on public.feature_suggestions
  for delete to authenticated using (auth0_id = (auth.jwt() ->> 'sub'));

drop policy if exists "admins delete any suggestion" on public.feature_suggestions;
create policy "admins delete any suggestion" on public.feature_suggestions
  for delete to authenticated
  using (coalesce((auth.jwt() -> 'https://mycollection.uk/roles') ? 'admin', false));

-- ===== Film diary (see setup/film-diary.sql) =====

create table if not exists public.film_diary (
  id               bigint generated always as identity primary key,
  user_id          text        not null default (auth.jwt() ->> 'sub'),
  watched_date     date        not null,
  name             text        not null,
  year             int,
  director         text,
  rating           numeric(2,1) check (rating is null or (rating >= 0.5 and rating <= 5)),
  rewatch          boolean     not null default false,
  tags             text[]      not null default '{}',
  -- Yes/No categories from the old sheet (Horror, A24, Pixar ...), stored as the names that are "Yes"
  flags            text[]      not null default '{}',
  foreign_language text,
  notes            text,
  tmdb_id          int,
  poster_path      text,
  runtime          int,
  created_at       timestamptz not null default now()
);

create index if not exists film_diary_user_date on public.film_diary (user_id, watched_date desc, id desc);

alter table public.film_diary enable row level security;

drop policy if exists "film_diary_select_own" on public.film_diary;
create policy "film_diary_select_own" on public.film_diary
  for select to authenticated using ((auth.jwt() ->> 'sub') = user_id);

drop policy if exists "film_diary_insert_own" on public.film_diary;
create policy "film_diary_insert_own" on public.film_diary
  for insert to authenticated with check ((auth.jwt() ->> 'sub') = user_id);

drop policy if exists "film_diary_update_own" on public.film_diary;
create policy "film_diary_update_own" on public.film_diary
  for update to authenticated using ((auth.jwt() ->> 'sub') = user_id)
  with check ((auth.jwt() ->> 'sub') = user_id);

drop policy if exists "film_diary_delete_own" on public.film_diary;
create policy "film_diary_delete_own" on public.film_diary
  for delete to authenticated using ((auth.jwt() ->> 'sub') = user_id);

grant select, insert, update, delete on public.film_diary to authenticated;

-- The old diary table is no longer used by the site.
drop table if exists public.diary_entries;
