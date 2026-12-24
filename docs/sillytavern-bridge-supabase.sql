-- Float × SillyTavern connector pairing storage.
create extension if not exists pgcrypto;

create table if not exists public.float_st_pairing_codes (
  code_hash text primary key,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  consumed_at timestamptz
);

create table if not exists public.float_st_connections (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  device jsonb not null default '{}'::jsonb,
  capabilities text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);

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
   returning * into v_code;

  if not found then
    raise exception 'pairing_code_invalid_or_expired';
  end if;

  insert into public.float_st_connections(token_hash, device, capabilities, last_seen_at)
  values (p_token_hash, coalesce(p_device, '{}'::jsonb), coalesce(p_capabilities, '{}'), now())
  returning id into v_id;

  return query select v_id;
end;
$$;

revoke all on function public.float_st_consume_pairing(text,text,jsonb,text[]) from public, anon, authenticated;
grant execute on function public.float_st_consume_pairing(text,text,jsonb,text[]) to service_role;
