-- Staffing company profiles and documents (Companies tab).
-- Run once in the Supabase SQL editor. Safe to run again.
-- Depends on is_admin() and set_audit_fields() from db_migration_add_editing.sql, and the "customer-documents"
-- storage bucket from db_migration_customer_documents.sql (company files are stored in the same private, admin-only bucket
-- under companies/<company id>/...).

-- 1) One profile row per staffing company (companies.id). Admin-only: it holds EINs and tax account numbers.
create table if not exists company_profiles (
  company_id     text primary key references companies(id) on delete cascade,
  ein            text,
  address_line1  text,
  address_line2  text,
  city           text,
  state          text,
  zip            text,
  state_ids      jsonb not null default '[]'::jsonb,   -- [{ "state": "NC", "withholding_id": "...", "sui_id": "..." }]
  adp_client_id  text,
  qbo_company_name text,
  bank_name      text,
  bank_last4     text,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  created_by     uuid references auth.users(id),
  updated_by     uuid references auth.users(id)
);
alter table company_profiles enable row level security;
drop trigger if exists trg_audit on company_profiles;
create trigger trg_audit before insert or update on company_profiles for each row execute function set_audit_fields();
grant select, insert, update on company_profiles to authenticated;
drop policy if exists "admin_select" on company_profiles;
create policy "admin_select" on company_profiles for select using (is_admin());
drop policy if exists "admin_insert" on company_profiles;
create policy "admin_insert" on company_profiles for insert with check (is_admin());
drop policy if exists "admin_update" on company_profiles;
create policy "admin_update" on company_profiles for update using (is_admin()) with check (is_admin());

-- 2) Documents (EIN paperwork, quarterly payroll reports, W-2/W-3s, insurance and licenses)
create table if not exists company_documents (
  id           text primary key,
  company_id   text not null references companies(id) on delete cascade,
  file_name    text not null,
  storage_path text not null,
  category     text not null default 'Other' check (category in ('EIN Paperwork','Quarterly Payroll Report','W-2 / W-3','Insurance & License','Other')),
  period       text,            -- e.g. '2026 Q3' or '2025'
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid references auth.users(id),
  updated_by   uuid references auth.users(id),
  is_deleted   boolean not null default false,
  deleted_at   timestamptz,
  deleted_by   uuid references auth.users(id)
);
create index if not exists idx_company_documents_company_id on company_documents(company_id);
alter table company_documents enable row level security;
drop trigger if exists trg_audit on company_documents;
create trigger trg_audit before insert or update on company_documents for each row execute function set_audit_fields();
grant select, insert, update on company_documents to authenticated;
drop policy if exists "admin_select" on company_documents;
create policy "admin_select" on company_documents for select using (is_admin());
drop policy if exists "admin_insert" on company_documents;
create policy "admin_insert" on company_documents for insert with check (is_admin());
drop policy if exists "admin_update" on company_documents;
create policy "admin_update" on company_documents for update using (is_admin()) with check (is_admin());
