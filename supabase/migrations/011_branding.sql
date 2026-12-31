alter table public.settings add column logo_url text not null default '',
  add column accent text not null default '' check (accent = '' or accent ~ '^#[0-9a-fA-F]{6}$');
