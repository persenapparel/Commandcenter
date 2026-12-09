-- REVIEW ONLY — not applied anywhere. Command Center print station queue.
-- Target: the STOREFRONT Supabase project (icxeuh…), where admin_users lives.
-- Separate from the POS project's Epson queue (pos_print_jobs), which stays as is.
--
-- What it does: the owner taps "Send to print station" on the iPad; a row is
-- added here; the laptop next to the Epson (Command Center open with "This
-- device is the print station" on) picks it up and prints it on the receipt
-- printer. Only signed-in owners (admin_users) can add, see or claim jobs.
-- Jobs hold the receipt layout built by the dashboard (escaped text only).
--
-- Before applying: same approval process as the other review-only files
-- (schema baseline → disposable database test → owner approval).

begin;

create table if not exists public.cc_print_jobs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  kind text not null check (kind in ('ticket','production','daily','receipt','other')),
  title text not null check (char_length(title) <= 120),
  html text not null check (char_length(html) <= 200000),
  status text not null default 'queued' check (status in ('queued','printing','printed','failed','cancelled')),
  claimed_at timestamptz,
  printed_at timestamptz,
  station text check (char_length(station) <= 60)
);
create index if not exists cc_print_jobs_queued_idx on public.cc_print_jobs (created_at) where status = 'queued';
alter table public.cc_print_jobs enable row level security;
revoke all on public.cc_print_jobs from public, anon;

drop policy if exists cc_print_jobs_admin_all on public.cc_print_jobs;
create policy cc_print_jobs_admin_all on public.cc_print_jobs
  for all to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
grant select, insert, update, delete on public.cc_print_jobs to authenticated;

commit;

-- Housekeeping (optional, run by hand now and then): delete printed jobs older than 30 days.
-- delete from public.cc_print_jobs where status in ('printed','cancelled') and created_at < now() - interval '30 days';

-- Rollback:
-- drop table if exists public.cc_print_jobs;
