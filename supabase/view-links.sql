-- View-only links for My Medication.
-- Run this once in the Supabase SQL Editor. It is safe to run again.
--
-- How it works: each owner can have one secret link token. Anyone holding the token can call
-- get_shared_medications() to read that owner's medications and doses. Nobody without the
-- token can read anything, and the token gives no way to change data.

-- 1. Remove the earlier email-invite sharing, if it was ever set up.
drop policy if exists medications_shared_viewer_read on public.medications;
drop policy if exists doses_shared_viewer_read on public.doses;
drop function if exists public.has_active_medication_share(uuid);
drop table if exists public.medication_shares;

-- 2. Make sure signed-in owners can only read and change their own records.
alter table public.medications enable row level security;
alter table public.doses enable row level security;

drop policy if exists medications_owner_manage on public.medications;
create policy medications_owner_manage
  on public.medications
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists doses_owner_manage on public.doses;
create policy doses_owner_manage
  on public.doses
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- 3. One link token per owner.
create table if not exists public.view_links (
  owner_user_id uuid primary key references auth.users(id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now()
);

alter table public.view_links enable row level security;
revoke all on public.view_links from anon, authenticated;
grant select, delete on public.view_links to authenticated;

drop policy if exists view_links_owner_read on public.view_links;
create policy view_links_owner_read
  on public.view_links
  for select
  to authenticated
  using (owner_user_id = auth.uid());

drop policy if exists view_links_owner_delete on public.view_links;
create policy view_links_owner_delete
  on public.view_links
  for delete
  to authenticated
  using (owner_user_id = auth.uid());

-- 4. Create or replace the signed-in owner's link. Replacing it makes the old link stop working.
create or replace function public.create_view_link()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_token text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to create a view-only link.';
  end if;

  new_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  insert into public.view_links (owner_user_id, token)
  values (auth.uid(), new_token)
  on conflict (owner_user_id) do update
    set token = excluded.token,
        created_at = now();

  return new_token;
end;
$$;

revoke all on function public.create_view_link() from public, anon;
grant execute on function public.create_view_link() to authenticated;

-- 5. Read-only access for anyone holding a valid token. Returns null for an unknown token.
create or replace function public.get_shared_medications(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'owner', coalesce(u.raw_user_meta_data ->> 'username', ''),
    'medications', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'name', m.name,
        'strength', m.strength,
        'quantity', m.quantity,
        'schedule', m.schedule,
        'interval_hours', m.interval_hours,
        -- Read this way so it also works before stopped-medications.sql has added the columns.
        'stopped_on', to_jsonb(m) ->> 'stopped_on',
        'stop_note', to_jsonb(m) ->> 'stop_note'
      ) order by m.name)
      from public.medications m
      where m.user_id = l.owner_user_id
    ), '[]'::jsonb),
    'doses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'medication_id', d.medication_id,
        'dose_date', d.dose_date,
        'dose_time', d.dose_time,
        'strength', to_jsonb(d) ->> 'strength',
        'quantity', to_jsonb(d) ->> 'quantity'
      ))
      from public.doses d
      where d.user_id = l.owner_user_id
    ), '[]'::jsonb)
  )
  from public.view_links l
  join auth.users u on u.id = l.owner_user_id
  where length(coalesce(p_token, '')) >= 32
    and l.token = p_token;
$$;

revoke all on function public.get_shared_medications(text) from public;
grant execute on function public.get_shared_medications(text) to anon, authenticated;
