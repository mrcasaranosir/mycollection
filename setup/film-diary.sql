-- Film Diary: one row per film watched.
-- Run once in Supabase > SQL Editor. Safe to run again.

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

-- 2026-12-18: TMDb genres for each diary entry (used by Wrapped). Applied directly to Supabase.
alter table public.film_diary add column if not exists genres text[];
