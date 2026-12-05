-- Maitri Tiffin Service: run this script in Supabase SQL Editor.
-- Then create the owner with Supabase Auth and set app_metadata.role = 'owner'
-- using the Supabase dashboard or trusted server tooling. Never expose service_role keys.
create extension if not exists pgcrypto;

create table if not exists public.daily_menus (
  menu_date date primary key,
  title text not null,
  description text not null default '',
  items text[] not null default '{}',
  image_url text not null default '',
  half_price integer not null default 70 check (half_price > 0),
  full_price integer not null default 100 check (full_price > 0),
  updated_at timestamptz not null default now()
);
create table if not exists public.service_settings (
  id integer primary key default 1 check (id = 1),
  unavailable_today boolean not null default false,
  accepting_orders boolean not null default true,
  lunch_open boolean not null default true,
  lunch_start time not null default '07:00',
  lunch_end time not null default '10:30',
  dinner_open boolean not null default true,
  dinner_start time not null default '14:00',
  dinner_end time not null default '18:30',
  daily_capacity integer not null default 40 check (daily_capacity >= 0),
  updated_at timestamptz not null default now()
);
insert into public.service_settings(id) values(1) on conflict(id) do nothing;
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_date date not null default ((now() at time zone 'Asia/Kolkata')::date),
  customer_name text not null,
  phone text not null,
  delivery_address text not null,
  area text not null,
  meal text not null check (meal in ('lunch','dinner')),
  portion text not null check (portion in ('half','full')),
  quantity integer not null check (quantity between 1 and 10),
  unit_price integer not null,
  total_price integer not null,
  status text not null default 'pending' check (status in ('pending','confirmed','preparing','out_for_delivery','delivered','cancelled')),
  owner_archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists orders_date_status_idx on public.orders(order_date,status);
alter table public.daily_menus enable row level security;
alter table public.service_settings enable row level security;
alter table public.orders enable row level security;

create or replace function public.is_maitri_owner() returns boolean language sql stable as $$
  select coalesce((auth.jwt()->'app_metadata'->>'role') = 'owner', false)
$$;
drop policy if exists "Public can read menus" on public.daily_menus;
create policy "Public can read menus" on public.daily_menus for select to anon, authenticated using (true);
drop policy if exists "Owner manages menus" on public.daily_menus;
create policy "Owner manages menus" on public.daily_menus for all to authenticated using (public.is_maitri_owner()) with check (public.is_maitri_owner());
drop policy if exists "Public can read service settings" on public.service_settings;
create policy "Public can read service settings" on public.service_settings for select to anon, authenticated using (true);
drop policy if exists "Owner manages service settings" on public.service_settings;
create policy "Owner manages service settings" on public.service_settings for all to authenticated using (public.is_maitri_owner()) with check (public.is_maitri_owner());
drop policy if exists "Owner manages orders" on public.orders;
create policy "Owner manages orders" on public.orders for all to authenticated using (public.is_maitri_owner()) with check (public.is_maitri_owner());

create or replace function public.get_remaining_capacity() returns integer
language plpgsql security definer set search_path=public as $$
declare cap integer; used integer;
begin
  select daily_capacity into cap from service_settings where id=1;
  select coalesce(sum(quantity),0) into used from orders where order_date=(now() at time zone 'Asia/Kolkata')::date and status <> 'cancelled';
  return greatest(0,coalesce(cap,0)-used);
end $$;
revoke all on function public.get_remaining_capacity() from public;
grant execute on function public.get_remaining_capacity() to anon, authenticated;

create or replace function public.place_tiffin_order(
  p_customer_name text, p_phone text, p_delivery_address text, p_area text,
  p_meal text, p_portion text, p_quantity integer
) returns table(order_id uuid, status text)
language plpgsql security definer set search_path=public as $$
declare cfg service_settings%rowtype; m daily_menus%rowtype; today_local date; local_time time;
  price integer; remaining integer; new_id uuid;
begin
  today_local := (now() at time zone 'Asia/Kolkata')::date;
  local_time := (now() at time zone 'Asia/Kolkata')::time;
  select * into cfg from service_settings where id=1 for update;
  if not found or cfg.unavailable_today then raise exception 'UNAVAILABLE'; end if;
  if not cfg.accepting_orders then raise exception 'CLOSED'; end if;
  if p_meal not in ('lunch','dinner') or p_portion not in ('half','full') or p_quantity not between 1 and 10 then raise exception 'INVALID_ORDER'; end if;
  if p_customer_name is null or length(trim(p_customer_name)) not between 1 and 100 or p_phone is null or length(trim(p_phone)) not between 10 and 18 or p_delivery_address is null or length(trim(p_delivery_address)) not between 3 and 250 or p_area is null or length(trim(p_area)) not between 2 and 120 then raise exception 'INVALID_DETAILS'; end if;
  if p_area !~* '(gotri|gotri road|gmers|gotri hospital)' then raise exception 'OUTSIDE_SERVICE_AREA'; end if;
  if p_meal='lunch' then
    if not cfg.lunch_open or local_time < cfg.lunch_start or local_time > cfg.lunch_end then raise exception 'CLOSED'; end if;
  else
    if not cfg.dinner_open or local_time < cfg.dinner_start or local_time > cfg.dinner_end then raise exception 'CLOSED'; end if;
  end if;
  select * into m from daily_menus where menu_date=today_local;
  if not found then raise exception 'MENU_NOT_SET'; end if;
  price := case when p_portion='half' then m.half_price else m.full_price end;
  -- Qualify table columns because this function also returns an output named `status`.
  select cfg.daily_capacity - coalesce(sum(o.quantity),0) into remaining
  from public.orders as o
  where o.order_date=today_local and o.status <> 'cancelled';
  if remaining < p_quantity then raise exception 'CAPACITY'; end if;
  insert into orders(order_date,customer_name,phone,delivery_address,area,meal,portion,quantity,unit_price,total_price)
  values(today_local,trim(p_customer_name),trim(p_phone),trim(p_delivery_address),trim(p_area),p_meal,p_portion,p_quantity,price,price*p_quantity)
  returning id into new_id;
  return query select new_id,'pending'::text;
end $$;
revoke all on function public.place_tiffin_order(text,text,text,text,text,text,integer) from public;
grant execute on function public.place_tiffin_order(text,text,text,text,text,text,integer) to anon, authenticated;

-- Storage setup (Dashboard > Storage): create a public bucket named "menu-images".
-- Add upload/update/delete policies for authenticated users whose app_metadata.role is "owner".
-- Customer order PII has no public SELECT policy; owner-only access is enforced by RLS.
