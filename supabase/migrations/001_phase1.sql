create type app_role as enum ('owner','manager','waiter','cook','cashier','receptionist','housekeeping','customer');
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text not null default '',
  role app_role not null default 'customer',
  active boolean not null default true
);
create table public.settings (
  id int primary key default 1 check (id = 1),
  restaurant_name text not null default 'Royal Palace' check (length(trim(restaurant_name)) >= 2),
  hotel_name text not null default 'Royal Palace Hotel',
  phone text not null default '', address text not null default '',
  hours text not null default '12 pm to 12 am',
  tax_bp int not null default 0 check (tax_bp between 0 and 5000),
  service_bp int not null default 0 check (service_bp between 0 and 5000),
  receipt_footer text not null default 'Thank you'
);
insert into public.settings default values;

create function public.my_role() returns app_role language sql stable security definer set search_path = '' as
$$ select role from public.profiles where id = auth.uid() and active $$;

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as
$$ begin insert into public.profiles (id, full_name) values (new.id, coalesce(new.email, '')); return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

insert into public.profiles (id, full_name) select id, coalesce(email, '') from auth.users on conflict do nothing;

alter table public.profiles enable row level security;
alter table public.settings enable row level security;
revoke all on public.profiles, public.settings from anon, authenticated;
grant select on public.settings to anon, authenticated;
grant update on public.settings to authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, role, active) on public.profiles to authenticated;

create policy settings_read on public.settings for select using (true);
create policy settings_owner on public.settings for update to authenticated using (public.my_role() = 'owner');
create policy profiles_read on public.profiles for select to authenticated using (id = auth.uid() or public.my_role() = 'owner');
create policy profiles_owner on public.profiles for update to authenticated using (public.my_role() = 'owner' and id <> auth.uid());
