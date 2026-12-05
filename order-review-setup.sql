-- Run in Supabase SQL Editor after supabase-schema.sql and notification-setup.sql.
-- Adds a reversible owner-only archive flag for reviewed orders.
alter table public.orders
  add column if not exists owner_archived boolean not null default false;
