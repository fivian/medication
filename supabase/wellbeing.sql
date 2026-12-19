-- Wellbeing page: things you rate from 1 to 10 (e.g. lumbar pain), and the ratings.
--
-- Run in the Supabase SQL Editor AFTER supabase/deleted-records.sql (run that again first if
-- you ran it before wellbeing was added). Safe to run again.

-- 1. Tables. ids are made by the app (crypto.randomUUID()). updated_at is when the record was
--    last created or changed on a device, not when it was uploaded.
create table if not exists public.wellbeing_items (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.wellbeing_ratings (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references public.wellbeing_items (id) on delete cascade,
  rating_date date not null,
  rating_time text not null,
  score smallint not null check (score between 1 and 10),
  note text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists wellbeing_items_user_id_idx on public.wellbeing_items (user_id);
create index if not exists wellbeing_ratings_user_id_idx on public.wellbeing_ratings (user_id);

-- 2. Signed-in owners can only read and change their own records. Viewers get nothing here;
--    they read through get_shared_wellbeing() below.
alter table public.wellbeing_items enable row level security;
alter table public.wellbeing_ratings enable row level security;
revoke all on public.wellbeing_items, public.wellbeing_ratings from anon;
grant select, insert, update, delete on public.wellbeing_items, public.wellbeing_ratings to authenticated;

drop policy if exists wellbeing_items_owner_manage on public.wellbeing_items;
create policy wellbeing_items_owner_manage on public.wellbeing_items
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists wellbeing_ratings_owner_manage on public.wellbeing_ratings;
create policy wellbeing_ratings_owner_manage on public.wellbeing_ratings
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- 3. Deleted items and ratings can't come back (functions from deleted-records.sql).
drop trigger if exists wellbeing_items_remember_deleted on public.wellbeing_items;
create trigger wellbeing_items_remember_deleted
  after delete on public.wellbeing_items
  for each row execute function public.remember_deleted_record();

drop trigger if exists wellbeing_ratings_remember_deleted on public.wellbeing_ratings;
create trigger wellbeing_ratings_remember_deleted
  after delete on public.wellbeing_ratings
  for each row execute function public.remember_deleted_record();

drop trigger if exists wellbeing_items_skip_deleted on public.wellbeing_items;
create trigger wellbeing_items_skip_deleted
  before insert on public.wellbeing_items
  for each row execute function public.skip_deleted_record();

drop trigger if exists wellbeing_ratings_skip_deleted on public.wellbeing_ratings;
create trigger wellbeing_ratings_skip_deleted
  before insert on public.wellbeing_ratings
  for each row execute function public.skip_deleted_record();

-- 4. Live updates on other open devices.
do $$
begin
  alter publication supabase_realtime add table public.wellbeing_items;
exception when duplicate_object or undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.wellbeing_ratings;
exception when duplicate_object or undefined_object then null;
end $$;

-- 5. Read-only access for view-only links (same token as get_shared_medications).
create or replace function public.get_shared_wellbeing(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name) order by i.name)
      from public.wellbeing_items i
      where i.user_id = l.owner_user_id
    ), '[]'::jsonb),
    'ratings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'item_id', r.item_id,
        'rating_date', r.rating_date,
        'rating_time', r.rating_time,
        'score', r.score,
        'note', r.note
      ))
      from public.wellbeing_ratings r
      where r.user_id = l.owner_user_id
    ), '[]'::jsonb)
  )
  from public.view_links l
  where length(coalesce(p_token, '')) >= 32
    and l.token = p_token;
$$;

revoke all on function public.get_shared_wellbeing(text) from public;
grant execute on function public.get_shared_wellbeing(text) to anon, authenticated;
