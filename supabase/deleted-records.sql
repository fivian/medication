-- Make deletes permanent.
--
-- Every device uploads (upserts) all the records it has. A device that still holds a copy
-- of a deleted record, for example one that was offline or is running an older version
-- of the app, would otherwise put it straight back in the cloud.
--
-- This script records every deleted record (medications, doses, and wellbeing items and
-- ratings) in public.deleted_records and makes
-- the database silently ignore any later attempt to insert one of those ids again. The app
-- also reads deleted_records to remove its own stale copies.
--
-- Run once in the Supabase SQL Editor. Safe to run again. Run it before supabase/wellbeing.sql,
-- which adds the same protection to the wellbeing tables.

create table if not exists public.deleted_records (
  table_name text not null,
  record_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  deleted_at timestamptz not null default now(),
  primary key (table_name, record_id)
);

-- Which tables can be listed. (Replaced rather than created with the table, so running this
-- again updates a table made by an earlier version of this script.)
alter table public.deleted_records drop constraint if exists deleted_records_table_name_check;
alter table public.deleted_records add constraint deleted_records_table_name_check
  check (table_name in ('medications', 'doses', 'wellbeing_items', 'wellbeing_ratings'));

create index if not exists deleted_records_user_id_idx on public.deleted_records (user_id);

alter table public.deleted_records enable row level security;
revoke all on public.deleted_records from anon, authenticated;
grant select on public.deleted_records to authenticated;

drop policy if exists deleted_records_owner_read on public.deleted_records;
create policy deleted_records_owner_read on public.deleted_records
  for select to authenticated
  using (user_id = auth.uid());

-- After a record is deleted, remember its id.
create or replace function public.remember_deleted_record()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.deleted_records (table_name, record_id, user_id)
  values (tg_table_name, old.id::text, old.user_id)
  on conflict (table_name, record_id) do nothing;
  return old;
end;
$$;

-- Before a record is inserted, skip it if it was deleted before (and skip a dose whose
-- medication was deleted, or a wellbeing rating whose item was deleted).
create or replace function public.skip_deleted_record()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.deleted_records
    where table_name = tg_table_name and record_id = new.id::text
  ) then
    return null;
  end if;

  -- medication_id only exists on doses (and item_id on wellbeing_ratings). Read them through
  -- to_jsonb() rather than as new.medication_id, which Postgres rejects when this runs for a
  -- table without that column.
  if tg_table_name = 'doses' and exists (
    select 1 from public.deleted_records
    where table_name = 'medications' and record_id = to_jsonb(new) ->> 'medication_id'
  ) then
    return null;
  end if;

  if tg_table_name = 'wellbeing_ratings' and exists (
    select 1 from public.deleted_records
    where table_name = 'wellbeing_items' and record_id = to_jsonb(new) ->> 'item_id'
  ) then
    return null;
  end if;

  return new;
end;
$$;

revoke all on function public.remember_deleted_record() from public, anon, authenticated;
revoke all on function public.skip_deleted_record() from public, anon, authenticated;

drop trigger if exists medications_remember_deleted on public.medications;
create trigger medications_remember_deleted
  after delete on public.medications
  for each row execute function public.remember_deleted_record();

drop trigger if exists doses_remember_deleted on public.doses;
create trigger doses_remember_deleted
  after delete on public.doses
  for each row execute function public.remember_deleted_record();

drop trigger if exists medications_skip_deleted on public.medications;
create trigger medications_skip_deleted
  before insert on public.medications
  for each row execute function public.skip_deleted_record();

drop trigger if exists doses_skip_deleted on public.doses;
create trigger doses_skip_deleted
  before insert on public.doses
  for each row execute function public.skip_deleted_record();
