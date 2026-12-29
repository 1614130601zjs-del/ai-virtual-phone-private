-- Float × SillyTavern connector pairing and lossless record storage.
create extension if not exists pgcrypto;

create table if not exists public.float_st_pairing_codes (
  code_hash text primary key,
  account_id text references public.app_users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  consumed_at timestamptz
);
alter table public.float_st_pairing_codes
  add column if not exists account_id text references public.app_users(id) on delete cascade;

create table if not exists public.float_st_connections (
  id uuid primary key default gen_random_uuid(),
  account_id text references public.app_users(id) on delete cascade,
  token_hash text not null unique,
  device jsonb not null default '{}'::jsonb,
  capabilities text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);
alter table public.float_st_connections
  add column if not exists account_id text references public.app_users(id) on delete cascade;

create index if not exists float_st_connections_account_idx
  on public.float_st_connections(account_id, created_at desc);

alter table public.float_st_pairing_codes enable row level security;
alter table public.float_st_connections enable row level security;
revoke all on public.float_st_pairing_codes from anon, authenticated;
revoke all on public.float_st_connections from anon, authenticated;
grant all on public.float_st_pairing_codes to service_role;
grant all on public.float_st_connections to service_role;

create or replace function public.float_st_consume_pairing(
  p_code_hash text,
  p_token_hash text,
  p_device jsonb,
  p_capabilities text[]
) returns table(connection_id uuid)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code public.float_st_pairing_codes%rowtype;
  v_id uuid;
begin
  update public.float_st_pairing_codes
     set consumed_at = now()
   where code_hash = p_code_hash
     and consumed_at is null
     and expires_at > now()
     and account_id is not null
   returning * into v_code;

  if not found then
    raise exception 'pairing_code_invalid_expired_or_unowned';
  end if;

  insert into public.float_st_connections(account_id, token_hash, device, capabilities, last_seen_at)
  values (v_code.account_id, p_token_hash, coalesce(p_device, '{}'::jsonb), coalesce(p_capabilities, '{}'), now())
  returning id into v_id;

  return query select v_id;
end;
$$;

revoke all on function public.float_st_consume_pairing(text,text,jsonb,text[]) from public, anon, authenticated;
grant execute on function public.float_st_consume_pairing(text,text,jsonb,text[]) to service_role;

create table if not exists public.float_st_records (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.float_st_connections(id) on delete cascade,
  kind text not null,
  source_id text not null,
  source_updated_at timestamptz,
  source_hash text,
  raw_payload jsonb not null,
  normalized jsonb,
  extensions jsonb,
  received_at timestamptz not null default now(),
  imported_at timestamptz,
  unique(connection_id, kind, source_id)
);
alter table public.float_st_records
  add column if not exists imported_at timestamptz;
create index if not exists float_st_records_connection_kind_idx
  on public.float_st_records(connection_id, kind, received_at desc);
alter table public.float_st_records enable row level security;
revoke all on public.float_st_records from anon, authenticated;
grant all on public.float_st_records to service_role;
