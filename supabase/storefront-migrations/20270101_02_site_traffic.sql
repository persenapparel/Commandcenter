-- Site traffic, more detail (Jan 1 2027). NOT APPLIED. Run only with Luke's yes.
-- Adds privacy-friendly detail to public.site_analytics_events so Command Center > Reports can show
-- where visitors come from and what they do. First-party only: no IP address, no browser fingerprint,
-- no name or email, no third-party tracker. The session id is a random id the website makes per visit.
--
-- What changes:
--   1. New optional columns (all nullable, so every existing row and the current website keep working):
--      referrer_host, utm_source, utm_medium, utm_campaign, device, landing_path, event_label, lang, value_cents.
--   2. More event types the website may send (the old three still work).
--   3. A per-visit cap: more than 150 events in 10 minutes from one session id are dropped quietly.
--   4. cc_site_traffic(from, to): owner-only summary for the Reports page, so it is not limited to 5,000 rows.
-- Nothing here touches any other table. Rollback: 20270101_02_site_traffic_ROLLBACK.sql

begin;

alter table public.site_analytics_events
  add column if not exists referrer_host text,
  add column if not exists utm_source text,
  add column if not exists utm_medium text,
  add column if not exists utm_campaign text,
  add column if not exists device text,
  add column if not exists landing_path text,
  add column if not exists event_label text,
  add column if not exists lang text,
  add column if not exists value_cents integer;

alter table public.site_analytics_events
  add constraint site_analytics_events_referrer_host_check
    check (referrer_host is null or (length(referrer_host) between 1 and 100 and referrer_host ~ '^[a-z0-9.-]+$')),
  add constraint site_analytics_events_utm_check
    check ((utm_source is null or (length(utm_source) between 1 and 60 and utm_source ~ '^[A-Za-z0-9 _.+-]+$'))
       and (utm_medium is null or (length(utm_medium) between 1 and 60 and utm_medium ~ '^[A-Za-z0-9 _.+-]+$'))
       and (utm_campaign is null or (length(utm_campaign) between 1 and 60 and utm_campaign ~ '^[A-Za-z0-9 _.+-]+$'))),
  add constraint site_analytics_events_device_check
    check (device is null or device in ('phone','tablet','desktop')),
  add constraint site_analytics_events_landing_path_check
    check (landing_path is null or (length(landing_path) between 1 and 100 and landing_path ~ '^/[a-zA-Z0-9/_-]*$')),
  add constraint site_analytics_events_event_label_check
    check (event_label is null or (length(event_label) between 1 and 60 and event_label ~ '^[A-Za-z0-9 _./-]+$')),
  add constraint site_analytics_events_lang_check
    check (lang is null or lang in ('en','es')),
  add constraint site_analytics_events_value_check
    check (value_cents is null or value_cents between 0 and 10000000);

-- More event types. The old check is replaced by a wider list.
alter table public.site_analytics_events drop constraint if exists site_analytics_events_event_type_check;
alter table public.site_analytics_events add constraint site_analytics_events_event_type_check check (event_type = any (array[
  'page_view','quote_started','design_lab_opened',
  'quote_sent','design_saved','add_to_cart','checkout_started','order_sent',
  'group_order_started','team_store_joined','drop_alert_joined','web_design_quote_sent',
  'phone_click','email_click','instagram_click','review_click','language_switch','search_page_view'
]::text[]));

drop policy if exists "public sends limited analytics" on public.site_analytics_events;
create policy "public sends limited analytics" on public.site_analytics_events for insert to anon, authenticated
  with check (event_type = any (array[
    'page_view','quote_started','design_lab_opened',
    'quote_sent','design_saved','add_to_cart','checkout_started','order_sent',
    'group_order_started','team_store_joined','drop_alert_joined','web_design_quote_sent',
    'phone_click','email_click','instagram_click','review_click','language_switch','search_page_view'
  ]::text[]));

-- The website may write only these columns. occurred_at and id stay server-set.
grant insert (referrer_host, utm_source, utm_medium, utm_campaign, device, landing_path, event_label, lang, value_cents)
  on public.site_analytics_events to anon, authenticated;
-- Owners read them (the select policy "owners read analytics" already limits rows to admins).
grant select (referrer_host, utm_source, utm_medium, utm_campaign, device, landing_path, event_label, lang, value_cents)
  on public.site_analytics_events to authenticated;

create index if not exists site_analytics_events_session_idx on public.site_analytics_events (session_id, occurred_at desc);

-- Per-visit cap: quietly drop an event when the same session already sent 150 in the last 10 minutes.
create or replace function public.site_analytics_events_cap() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if (select count(*) from public.site_analytics_events e
        where e.session_id = new.session_id and e.occurred_at > now() - interval '10 minutes') >= 150 then
    return null;
  end if;
  return new;
end $$;
revoke all on function public.site_analytics_events_cap() from public, anon, authenticated;
drop trigger if exists site_analytics_events_cap on public.site_analytics_events;
create trigger site_analytics_events_cap before insert on public.site_analytics_events
  for each row execute function public.site_analytics_events_cap();

-- Owner-only summary for Command Center > Reports. Returns one JSON object.
create or replace function public.cc_site_traffic(p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare r jsonb;
begin
  if not public.is_persen_admin() then raise exception 'owners only' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to <= p_from then raise exception 'bad date range'; end if;
  if p_to - p_from > interval '800 days' then raise exception 'range too long'; end if;
  with ev as (
    select * from public.site_analytics_events where occurred_at >= p_from and occurred_at < p_to
  ), firsts as (
    select distinct on (session_id) session_id, coalesce(landing_path, page_path) as landing, referrer_host, utm_source, utm_medium, utm_campaign, device, lang
    from ev order by session_id, occurred_at
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'totals', (select jsonb_build_object(
        'events', count(*),
        'page_views', count(*) filter (where event_type = 'page_view'),
        'sessions', count(distinct session_id),
        'sessions_with_quote_start', count(distinct session_id) filter (where event_type = 'quote_started'),
        'sessions_with_quote_sent', count(distinct session_id) filter (where event_type in ('quote_sent','web_design_quote_sent','order_sent'))
      ) from ev),
    'daily', coalesce((select jsonb_agg(d order by d->>'day') from (
        select jsonb_build_object('day', to_char((occurred_at at time zone 'America/New_York')::date, 'YYYY-MM-DD'),
          'page_views', count(*) filter (where event_type = 'page_view'),
          'sessions', count(distinct session_id),
          'quote_started', count(*) filter (where event_type = 'quote_started'),
          'quote_sent', count(*) filter (where event_type in ('quote_sent','web_design_quote_sent','order_sent'))) d
        from ev group by (occurred_at at time zone 'America/New_York')::date) x), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('type', event_type, 'count', n, 'sessions', s) order by n desc)
        from (select event_type, count(*) n, count(distinct session_id) s from ev group by 1) x), '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('path', page_path, 'views', n, 'sessions', s) order by n desc)
        from (select page_path, count(*) n, count(distinct session_id) s from ev where event_type = 'page_view' group by 1 order by 2 desc limit 100) x), '[]'::jsonb),
    'landings', coalesce((select jsonb_agg(jsonb_build_object('path', landing, 'sessions', n) order by n desc)
        from (select landing, count(*) n from firsts group by 1 order by 2 desc limit 100) x), '[]'::jsonb),
    'referrers', coalesce((select jsonb_agg(jsonb_build_object('host', coalesce(referrer_host, '(direct)'), 'sessions', n) order by n desc)
        from (select referrer_host, count(*) n from firsts group by 1 order by 2 desc limit 50) x), '[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object('source', utm_source, 'medium', utm_medium, 'campaign', utm_campaign, 'sessions', n) order by n desc)
        from (select utm_source, utm_medium, utm_campaign, count(*) n from firsts where utm_source is not null group by 1,2,3 order by 4 desc limit 50) x), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('device', coalesce(device, 'unknown'), 'sessions', n) order by n desc)
        from (select device, count(*) n from firsts group by 1) x), '[]'::jsonb),
    'langs', coalesce((select jsonb_agg(jsonb_build_object('lang', coalesce(lang, 'unknown'), 'sessions', n) order by n desc)
        from (select lang, count(*) n from firsts group by 1) x), '[]'::jsonb),
    'labels', coalesce((select jsonb_agg(jsonb_build_object('type', event_type, 'label', event_label, 'count', n) order by n desc)
        from (select event_type, event_label, count(*) n from ev where event_label is not null group by 1,2 order by 3 desc limit 100) x), '[]'::jsonb),
    'quote_pages', coalesce((select jsonb_agg(jsonb_build_object('landing', landing, 'sessions', n) order by n desc)
        from (select f.landing, count(*) n from firsts f
              where exists (select 1 from ev where ev.session_id = f.session_id and ev.event_type in ('quote_sent','web_design_quote_sent','order_sent'))
              group by 1 order by 2 desc limit 50) x), '[]'::jsonb)
  ) into r;
  return r;
end $$;
revoke all on function public.cc_site_traffic(timestamptz, timestamptz) from public, anon;
grant execute on function public.cc_site_traffic(timestamptz, timestamptz) to authenticated;

commit;
