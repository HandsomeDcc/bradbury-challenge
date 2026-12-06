-- The Bradbury Challenge · Supabase schema (idempotent; safe to re-run)
-- One generic row per synced item, last-write-wins per item:
--   kind 'note'  key = reflection id   value {day, work, text, at}
--   kind 'read'  key = "<day>-<kind>"  value {v: true|false}
--   kind 'pref'  key = themeId|fontStep|script|orderMode|startDate   value {v: ...}
-- Deletions are tombstones (deleted = true) so they sync to other devices.

create table if not exists public.sync_items (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text        not null check (kind in ('note', 'read', 'pref')),
  key        text        not null check (char_length(key) between 1 and 64),
  value      jsonb       not null default '{}'::jsonb check (pg_column_size(value) <= 32768),
  deleted    boolean     not null default false,
  updated_at timestamptz not null default now(),   -- client edit time (clamped), used for last-write-wins
  synced_at  timestamptz not null default now(),   -- server time of last write, used for incremental pull
  primary key (user_id, kind, key)
);

create index if not exists sync_items_user_synced_idx on public.sync_items (user_id, synced_at);

alter table public.sync_items enable row level security;

-- Data API access: signed-in users only; anon gets nothing.
revoke all on table public.sync_items from public, anon;
grant select, insert, update, delete on table public.sync_items to authenticated;
revoke truncate, references, trigger on table public.sync_items from authenticated;

drop policy if exists sync_items_select on public.sync_items;
drop policy if exists sync_items_insert on public.sync_items;
drop policy if exists sync_items_update on public.sync_items;
drop policy if exists sync_items_delete on public.sync_items;

create policy sync_items_select on public.sync_items for select to authenticated
  using ((select auth.uid()) = user_id);
create policy sync_items_insert on public.sync_items for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy sync_items_update on public.sync_items for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy sync_items_delete on public.sync_items for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Guard trigger (SECURITY INVOKER): clamp future timestamps, cap rows per user,
-- keep the newer row when a stale device pushes (server-side last-write-wins).
create or replace function public.sync_items_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.updated_at > now() + interval '5 minutes' then
    new.updated_at := now();
  end if;
  if tg_op = 'INSERT' then
    if (select count(*) from public.sync_items where user_id = new.user_id) >= 20000 then
      raise exception 'sync item limit reached' using errcode = '54000';
    end if;
  elsif tg_op = 'UPDATE' then
    if old.updated_at > new.updated_at then
      return null;  -- stale write: keep the existing newer row
    end if;
  end if;
  new.synced_at := now();
  return new;
end;
$$;

revoke all on function public.sync_items_guard() from public, anon, authenticated;

drop trigger if exists sync_items_guard on public.sync_items;
create trigger sync_items_guard
  before insert or update on public.sync_items
  for each row execute function public.sync_items_guard();

-- Keep-alive target: a harmless read that touches the database (called by the GitHub Actions cron).
create or replace function public.ping()
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$ select now() $$;

revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
