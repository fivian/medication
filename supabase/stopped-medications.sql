-- Stopped medications: when you stopped taking a medication, and an optional note
-- (e.g. "Replaced by Amlodipine"). Also the general notes box in Edit medication.
--
-- Run in the Supabase SQL Editor AFTER supabase/view-links.sql. Safe to run again.
-- It only adds empty columns and updates the view-only link function; no existing
-- records are changed, and older versions of the app keep working.

-- 1. stopped_on is empty (null) for a medication you are still taking.
alter table public.medications add column if not exists stopped_on date;
alter table public.medications add column if not exists stop_note text not null default '';

-- General notes about a medication. Private to the owner: left out of view-only links below.
alter table public.medications add column if not exists notes text not null default '';

-- The strength and quantity of each dose, so changing a medication keeps its history right.
-- Empty means the same as the medication's.
alter table public.doses add column if not exists strength text not null default '';
alter table public.doses add column if not exists quantity text not null default '';

-- 2. Include the stop date and stop note, and each dose's strength, in view-only links. Same function as in view-links.sql.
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

-- 3. Tell the API about the new columns straight away.
notify pgrst, 'reload schema';
