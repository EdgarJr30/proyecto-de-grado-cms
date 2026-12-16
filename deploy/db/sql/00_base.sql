-- Lo que Supabase daba por hecho: roles, esquemas auth/storage y permisos por defecto.
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role mlm_api login noinherit;           -- servicio de MLM (deploy/api)
create role authenticator login noinherit;     -- PostgREST
grant anon, authenticated to authenticator;
grant authenticated to mlm_api;                -- consulta "como el usuario", con sus permisos

create schema extensions;
create extension pgcrypto with schema extensions;
revoke create on schema public from public;

-- Igual que en Supabase, pero anon no recibe nada por defecto.
alter default privileges in schema public grant all on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  encrypted_password text not null,            -- bcrypt, mismo formato que Supabase
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  last_sign_in_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index auth_users_email_uk on auth.users (lower(email));
create table auth.refresh_tokens (
  token_hash text primary key,                 -- sha256; el token en claro nunca se guarda
  session_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index on auth.refresh_tokens(session_id);
create index on auth.refresh_tokens(user_id);

-- El usuario sale del JWT que validan PostgREST y el servicio de MLM.
create function auth.jwt() returns jsonb language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select auth.jwt() ->> 'role' $$;
grant usage on schema auth to anon, authenticated, service_role, mlm_api;

-- Catálogo de archivos. El contenido vive en disco; los permisos, en las políticas de storage.objects.
create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean not null default false);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null references storage.buckets(id),
  name text not null,
  owner uuid default auth.uid(),
  size_bytes bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated, mlm_api;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets, storage.objects to mlm_api;
create policy mlm_api_lee on storage.objects for select to mlm_api using (true);
