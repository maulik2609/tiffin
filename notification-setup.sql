-- Maitri order tracking + WhatsApp notifications migration.
-- Run this AFTER supabase-schema.sql. This replaces the previous order RPC.
create extension if not exists pgcrypto;

alter table public.orders add column if not exists tracking_token text;
alter table public.orders add column if not exists customer_whatsapp_opt_in boolean not null default false;
alter table public.orders add column if not exists whatsapp_opted_in_at timestamptz;
update public.orders set tracking_token=replace(gen_random_uuid()::text,'-','') where tracking_token is null;
alter table public.orders alter column tracking_token set not null;
create unique index if not exists orders_tracking_token_uidx on public.orders(tracking_token);

create table if not exists public.notification_events (
  event_key text primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  outcome text not null default 'sending' check (outcome in ('sending','sent','failed')),
  created_at timestamptz not null default now(),
  error_message text
);
alter table public.notification_events enable row level security;
revoke all on public.notification_events from anon, authenticated;
grant all on public.notification_events to service_role;

drop function if exists public.place_tiffin_order(text,text,text,text,text,text,integer);
create or replace function public.place_tiffin_order(
  p_customer_name text, p_phone text, p_delivery_address text, p_area text,
  p_meal text, p_portion text, p_quantity integer, p_whatsapp_opt_in boolean
) returns table(order_id uuid, status text, tracking_token text)
language plpgsql security definer set search_path=public as $$
declare cfg service_settings%rowtype; m daily_menus%rowtype; today_local date; local_time time;
  price integer; remaining integer; new_id uuid; new_token text;
begin
  today_local := (now() at time zone 'Asia/Kolkata')::date;
  local_time := (now() at time zone 'Asia/Kolkata')::time;
  select * into cfg from public.service_settings where id=1 for update;
  if not found or cfg.unavailable_today then raise exception 'UNAVAILABLE'; end if;
  if not cfg.accepting_orders then raise exception 'CLOSED'; end if;
  if p_meal not in ('lunch','dinner') or p_portion not in ('half','full') or p_quantity not between 1 and 10 then raise exception 'INVALID_ORDER'; end if;
  if p_whatsapp_opt_in is distinct from true then raise exception 'WHATSAPP_OPT_IN_REQUIRED'; end if;
  if p_customer_name is null or length(trim(p_customer_name)) not between 1 and 100
     or p_phone is null or length(trim(p_phone)) not between 10 and 18
     or p_delivery_address is null or length(trim(p_delivery_address)) not between 3 and 250
     or p_area is null or length(trim(p_area)) not between 2 and 120 then raise exception 'INVALID_DETAILS'; end if;
  if p_area !~* '(gotri|gotri road|gmers|gotri hospital)' then raise exception 'OUTSIDE_SERVICE_AREA'; end if;
  if p_meal='lunch' then
    if not cfg.lunch_open or local_time < cfg.lunch_start or local_time > cfg.lunch_end then raise exception 'CLOSED'; end if;
  else
    if not cfg.dinner_open or local_time < cfg.dinner_start or local_time > cfg.dinner_end then raise exception 'CLOSED'; end if;
  end if;
  select * into m from public.daily_menus where menu_date=today_local;
  if not found then raise exception 'MENU_NOT_SET'; end if;
  price := case when p_portion='half' then m.half_price else m.full_price end;
  select cfg.daily_capacity - coalesce(sum(o.quantity),0) into remaining
    from public.orders as o where o.order_date=today_local and o.status <> 'cancelled';
  if remaining < p_quantity then raise exception 'CAPACITY'; end if;
  -- gen_random_uuid() is available in Supabase's pg_catalog search path;
  -- remove separators to keep a compact, cryptographically random token.
  new_token := replace(gen_random_uuid()::text,'-','');
  insert into public.orders(order_date,customer_name,phone,delivery_address,area,meal,portion,quantity,unit_price,total_price,tracking_token,customer_whatsapp_opt_in,whatsapp_opted_in_at)
    values(today_local,trim(p_customer_name),trim(p_phone),trim(p_delivery_address),trim(p_area),p_meal,p_portion,p_quantity,price,price*p_quantity,new_token,true,now())
    returning id into new_id;
  return query select new_id,'pending'::text,new_token;
end $$;
revoke all on function public.place_tiffin_order(text,text,text,text,text,text,integer,boolean) from public;
grant execute on function public.place_tiffin_order(text,text,text,text,text,text,integer,boolean) to anon, authenticated;

create or replace function public.get_order_status(p_tracking_token text)
returns table(status text, meal text, portion text, quantity integer, total_price integer)
language sql stable security definer set search_path=public as $$
  select o.status,o.meal,o.portion,o.quantity,o.total_price
  from public.orders as o
  where o.tracking_token=p_tracking_token
  limit 1
$$;
revoke all on function public.get_order_status(text) from public;
grant execute on function public.get_order_status(text) to anon, authenticated;

-- Allows legacy orders to be tracked with their full UUID reference plus the
-- phone number on the order. Only status and meal details are returned.
create or replace function public.get_order_status_by_reference(p_order_id uuid, p_phone text)
returns table(status text, meal text, portion text, quantity integer, total_price integer)
language sql stable security definer set search_path=public as $$
  select o.status,o.meal,o.portion,o.quantity,o.total_price
  from public.orders as o
  where o.id=p_order_id
    and regexp_replace(o.phone,'[^0-9]','','g') = regexp_replace(coalesce(p_phone,''),'[^0-9]','','g')
  limit 1
$$;
revoke all on function public.get_order_status_by_reference(uuid,text) from public;
grant execute on function public.get_order_status_by_reference(uuid,text) to anon, authenticated;

-- Short 12-character order code + the order phone. Works with both the
-- tracking token (new orders) and the UUID prefix (orders saved by the old RPC).
create or replace function public.get_order_status_by_code(p_code text, p_phone text)
returns table(status text, meal text, portion text, quantity integer, total_price integer)
language plpgsql stable security definer set search_path=public as $$
declare short_code text; phone_digits text; match_count integer;
begin
  short_code := lower(regexp_replace(coalesce(p_code,''),'[^a-fA-F0-9]','','g'));
  phone_digits := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
  if length(short_code) <> 12 or length(phone_digits) < 10 then return; end if;
  select count(*) into match_count
    from public.orders as o
    where regexp_replace(o.phone,'[^0-9]','','g')=phone_digits
      and (left(lower(o.tracking_token),12)=short_code
        or left(lower(replace(o.id::text,'-','')),12)=short_code);
  if match_count <> 1 then return; end if;
  return query
    select o.status,o.meal,o.portion,o.quantity,o.total_price
    from public.orders as o
    where regexp_replace(o.phone,'[^0-9]','','g')=phone_digits
      and (left(lower(o.tracking_token),12)=short_code
        or left(lower(replace(o.id::text,'-','')),12)=short_code)
    limit 1;
end $$;
revoke all on function public.get_order_status_by_code(text,text) from public;
grant execute on function public.get_order_status_by_code(text,text) to anon, authenticated;

grant usage on schema public to anon, authenticated;
grant select on public.daily_menus, public.service_settings to anon, authenticated;
grant insert, update on public.daily_menus, public.service_settings to authenticated;
grant select, update on public.orders to authenticated;

notify pgrst, 'reload schema';
