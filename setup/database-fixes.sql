-- ===== Extras that the live site had but the README didn't list =====
alter table public.user_app_state add column if not exists tag_colors jsonb default '{}'::jsonb;

drop policy if exists "users delete own suggestions" on public.feature_suggestions;
create policy "users delete own suggestions" on public.feature_suggestions
  for delete to authenticated using (auth0_id = (auth.jwt() ->> 'sub'));

drop policy if exists "admins delete any suggestion" on public.feature_suggestions;
create policy "admins delete any suggestion" on public.feature_suggestions
  for delete to authenticated
  using (coalesce((auth.jwt() -> 'https://mycollection.uk/roles') ? 'admin', false));

drop policy if exists "diary_insert_own" on public.diary_entries;
create policy "diary_insert_own" on public.diary_entries
  for insert to authenticated with check ((auth.jwt() ->> 'sub') = user_id);
