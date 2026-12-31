create table public.categories (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) >= 2),
  sort int not null default 0
);
create table public.menu_items (
  id bigint generated always as identity primary key,
  category_id bigint not null references public.categories on delete restrict,
  name text not null check (length(trim(name)) >= 2),
  description text not null default '', allergens text not null default '',
  price_paisa int not null check (price_paisa > 0),
  deal_paisa int check (deal_paisa > 0), deal_from time, deal_to time,
  prep_minutes int not null default 15 check (prep_minutes between 1 and 240),
  station text not null default 'kitchen',
  spice int not null default 0 check (spice between 0 and 3),
  vegetarian boolean not null default false,
  signature boolean not null default false,
  available boolean not null default true,
  sizes jsonb not null default '[]', addons jsonb not null default '[]',
  image_url text not null default '', sort int not null default 0
);
alter table public.settings add column hero_url text not null default '';
alter table public.categories enable row level security;
alter table public.menu_items enable row level security;
revoke all on public.categories, public.menu_items from anon, authenticated;
grant select on public.categories, public.menu_items to anon, authenticated;
grant insert, update, delete on public.categories, public.menu_items to authenticated;
create policy cat_read on public.categories for select using (true);
create policy item_read on public.menu_items for select using (true);
create policy cat_write on public.categories for all to authenticated
  using (public.my_role() in ('owner','manager')) with check (public.my_role() in ('owner','manager'));
create policy item_write on public.menu_items for all to authenticated
  using (public.my_role() in ('owner','manager')) with check (public.my_role() in ('owner','manager'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 1048576, '{image/jpeg,image/png,image/webp}');
create policy media_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.my_role() in ('owner','manager'));
