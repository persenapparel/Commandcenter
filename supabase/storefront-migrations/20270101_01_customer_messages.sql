-- Customer messages log (Jan 1 2027). NOT APPLIED. Run only with Luke's yes.
-- One row per message sent (review request email or order-ready text), so the same order never gets it twice.
-- Owner-only. The cc-customer-message function writes here; nothing is sent by this script.
create table if not exists public.cc_customer_messages (
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in ('review','ready_text')),
  order_kind text not null check (char_length(order_kind) between 1 and 20),
  order_id text not null check (char_length(order_id) between 1 and 64),
  sent_to text check (sent_to is null or char_length(sent_to) <= 200),
  created_at timestamptz not null default now(),
  unique (action, order_kind, order_id)
);
alter table public.cc_customer_messages enable row level security;
drop policy if exists cc_customer_messages_owner on public.cc_customer_messages;
create policy cc_customer_messages_owner on public.cc_customer_messages for select to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
revoke all on public.cc_customer_messages from anon;
