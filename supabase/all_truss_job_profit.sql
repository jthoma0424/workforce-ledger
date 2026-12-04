-- All Truss job profit (QuickBooks invoices less posted material relief, plus ADP labor and fixed costs).
-- Run once in the Supabase SQL editor. Safe to run again.

-- 1) Remember which invoice each posted relief belongs to (the Structure number on the Material Summary),
--    plus the job name and category, so job profit can match relief to invoices later.
alter table public.relief_log add column if not exists invoice_number text;
alter table public.relief_log add column if not exists job_name text;
alter table public.relief_log add column if not exists category text;
create index if not exists relief_log_invoice_idx on public.relief_log (realm_id, invoice_number);

-- 2) Hours and labor cost per employee per day, loaded from the ADP report on the All Truss Settings tab.
create table if not exists public.at_labor_days (
  work_date    date    not null,
  employee     text    not null,
  hours        numeric not null default 0,
  ot_hours     numeric not null default 0,
  rate         numeric,
  cost         numeric not null default 0,
  source_file  text,
  loaded_at    timestamptz not null default now(),
  primary key (work_date, employee)
);
create index if not exists at_labor_days_date_idx on public.at_labor_days (work_date);

alter table public.at_labor_days enable row level security;
grant select, insert, update, delete on public.at_labor_days to authenticated;
drop policy if exists "auth_read" on public.at_labor_days;
create policy "auth_read" on public.at_labor_days for select to authenticated using (true);
drop policy if exists "admin_insert" on public.at_labor_days;
create policy "admin_insert" on public.at_labor_days for insert to authenticated with check (is_admin());
drop policy if exists "admin_update" on public.at_labor_days;
create policy "admin_update" on public.at_labor_days for update to authenticated using (is_admin()) with check (is_admin());
drop policy if exists "admin_delete" on public.at_labor_days;
create policy "admin_delete" on public.at_labor_days for delete to authenticated using (is_admin());

-- The flat fixed cost per working day is saved in the existing at_settings table (key fixed_daily_cost): nothing to create.
