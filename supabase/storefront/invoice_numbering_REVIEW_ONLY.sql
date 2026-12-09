-- REVIEW ONLY — not applied anywhere. Sequential invoice and estimate numbers.
-- Target: the STOREFRONT Supabase project (icxeuh…), where business_invoices and
-- admin_users live. NOT the POS project (naaqcs…).
--
-- Why: invoice numbers are made in the browser from the clock
-- (PA-2026-<9 digits>), so they are not in order and nothing guarantees they are
-- unique (PROJECT_STATUS.md P2-4). After this runs, admin.js gets PA-2026-0001,
-- PA-2026-0002, … from next_invoice_number(). Until it runs, admin.js keeps
-- using the old numbers, so the dashboard works either way.
--
-- Before applying (approval process: reason → tables → rollback → staging test → owner approval):
--   1. Take the P1-5 schema-only dump so this can be reviewed against the real schema.
--   2. Run step 0 below. If it returns any rows, fix those duplicates first or
--      the unique index in step 3 will fail (and the whole transaction rolls back).
--   3. Test in a disposable database restored from the schema dump.
--
-- Old numbers (9 digits after the year) can never collide with new ones
-- (4+ digits, counting up from 0001), so existing invoices keep their numbers.

-- Step 0 (read-only pre-check): any duplicate invoice numbers today?
select invoice_number, count(*) from public.business_invoices group by invoice_number having count(*) > 1;

begin;

-- Step 1: one counter per calendar year (New York time). Not readable by any client role.
create table if not exists public.invoice_number_counters (
  year integer primary key,
  last_value integer not null default 0 check (last_value >= 0)
);
alter table public.invoice_number_counters enable row level security;
revoke all on public.invoice_number_counters from public, anon, authenticated;

-- Step 2: admin-only function that hands out the next number atomically.
-- The upsert locks the year's row, so two devices saving at once get different numbers.
create or replace function public.next_invoice_number()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year integer := extract(year from (now() at time zone 'America/New_York'))::integer;
  v_next integer;
begin
  if auth.uid() is null or not exists (select 1 from public.admin_users where user_id = auth.uid()) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  insert into public.invoice_number_counters (year, last_value) values (v_year, 1)
  on conflict (year) do update set last_value = public.invoice_number_counters.last_value + 1
  returning last_value into v_next;
  return 'PA-' || v_year || '-' || lpad(v_next::text, 4, '0');
end;
$$;
revoke all on function public.next_invoice_number() from public, anon;
grant execute on function public.next_invoice_number() to authenticated;

-- Step 3: the database refuses a duplicate number from now on.
create unique index if not exists business_invoices_invoice_number_key
  on public.business_invoices (invoice_number);

commit;

-- Rollback (restores today's behavior; admin.js falls back to clock numbers automatically):
-- begin;
-- drop index if exists public.business_invoices_invoice_number_key;
-- drop function if exists public.next_invoice_number();
-- drop table if exists public.invoice_number_counters;
-- commit;
