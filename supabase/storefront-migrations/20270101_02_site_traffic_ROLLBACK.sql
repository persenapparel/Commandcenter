-- Rollback for 20270101_02_site_traffic.sql. Puts site_analytics_events back exactly as it was on Jan 1 2027.
-- Events of the new types cannot stay under the old three-type rule, so they are deleted first
-- (page views, quote starts and Design Lab opens are kept). The new columns and their values are dropped.
begin;
drop function if exists public.cc_site_traffic(timestamptz, timestamptz);
drop trigger if exists site_analytics_events_cap on public.site_analytics_events;
drop function if exists public.site_analytics_events_cap();
drop index if exists public.site_analytics_events_session_idx;

delete from public.site_analytics_events where event_type not in ('page_view','quote_started','design_lab_opened');

drop policy if exists "public sends limited analytics" on public.site_analytics_events;
create policy "public sends limited analytics" on public.site_analytics_events for insert to anon, authenticated
  with check (event_type = any (array['page_view'::text, 'quote_started'::text, 'design_lab_opened'::text]));

alter table public.site_analytics_events drop constraint if exists site_analytics_events_event_type_check;
alter table public.site_analytics_events add constraint site_analytics_events_event_type_check
  check (event_type = any (array['page_view'::text, 'quote_started'::text, 'design_lab_opened'::text]));

alter table public.site_analytics_events
  drop constraint if exists site_analytics_events_referrer_host_check,
  drop constraint if exists site_analytics_events_utm_check,
  drop constraint if exists site_analytics_events_device_check,
  drop constraint if exists site_analytics_events_landing_path_check,
  drop constraint if exists site_analytics_events_event_label_check,
  drop constraint if exists site_analytics_events_lang_check,
  drop constraint if exists site_analytics_events_value_check;

-- Dropping the columns also drops their column grants.
alter table public.site_analytics_events
  drop column if exists referrer_host,
  drop column if exists utm_source,
  drop column if exists utm_medium,
  drop column if exists utm_campaign,
  drop column if exists device,
  drop column if exists landing_path,
  drop column if exists event_label,
  drop column if exists lang,
  drop column if exists value_cents;
commit;
