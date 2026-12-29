-- Migração inicial do Controle Financeiro para Supabase.
-- Cria armazenamento de snapshot único por usuário com Row Level Security (RLS) estrita.

create table if not exists public.finance_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  schema_version integer not null default 1 check (schema_version >= 1),
  -- Limite defensivo de 10 MB por snapshot; um histórico pessoal típico ocupa poucos KB.
  state jsonb not null check (
    jsonb_typeof(state) = 'object'
    and octet_length(state::text) <= 10485760
  ),
  updated_at timestamptz not null default now()
);

comment on table public.finance_snapshots is
  'Snapshot completo do estado financeiro de cada usuário, protegido por RLS.';

-- Mantém updated_at sempre atualizado em inserts/updates.
create or replace function public.set_finance_snapshots_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_finance_snapshots_updated_at on public.finance_snapshots;
create trigger trg_finance_snapshots_updated_at
  before insert or update on public.finance_snapshots
  for each row
  execute function public.set_finance_snapshots_updated_at();

-- Row Level Security (RLS) obrigatória: cada usuário só acessa a própria linha.
revoke all on public.finance_snapshots from anon, public, authenticated;
revoke execute on function public.set_finance_snapshots_updated_at() from public, anon, authenticated;
grant select, insert, update on public.finance_snapshots to authenticated;
alter table public.finance_snapshots enable row level security;
alter table public.finance_snapshots force row level security;

drop policy if exists "finance_snapshots_select_own" on public.finance_snapshots;
create policy "finance_snapshots_select_own"
  on public.finance_snapshots
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "finance_snapshots_insert_own" on public.finance_snapshots;
create policy "finance_snapshots_insert_own"
  on public.finance_snapshots
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "finance_snapshots_update_own" on public.finance_snapshots;
create policy "finance_snapshots_update_own"
  on public.finance_snapshots
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "finance_snapshots_delete_own" on public.finance_snapshots;
