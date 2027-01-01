-- Web design clients and their Stripe accounts (Dec 31 2026). NOT APPLIED. Run only with Luke's yes.
-- Owner-only table. Stripe Connect stays off until Luke turns it on (see cc-stripe-connect).
create table if not exists public.cc_web_clients (
  id uuid primary key default gen_random_uuid(),
  business_name text not null check (char_length(business_name) between 1 and 120),
  contact_email text check (contact_email is null or char_length(contact_email) <= 200),
  plan text check (plan is null or plan in ('storefront','system','command')),
  stripe_account_id text check (stripe_account_id is null or stripe_account_id ~ '^acct_[A-Za-z0-9]{6,40}$'),
  charges_enabled boolean not null default false,
  notes text check (notes is null or char_length(notes) <= 2000),
  created_at timestamptz not null default now()
);
alter table public.cc_web_clients enable row level security;
drop policy if exists cc_web_clients_owner on public.cc_web_clients;
create policy cc_web_clients_owner on public.cc_web_clients for all to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
revoke all on public.cc_web_clients from anon;
