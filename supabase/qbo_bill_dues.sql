-- QuickBooks bills due: shows past-due bills and bills due in the next 15 days beside each company's bank balance.
-- Run once in Supabase > SQL Editor (after qbo_multi_setup.sql). Safe to run more than once.

-- One row per company, refreshed with the bank balances (the hourly pull and the "Refresh from QuickBooks" button).
create table if not exists public.bill_dues_latest (
  company_key      text primary key,                 -- same keys as bank_balances_latest
  as_of            date not null,                    -- the day the pull ran (Eastern time)
  soon_days        int  not null default 15,
  past_due_amount  numeric(14,2) not null default 0, -- unpaid bills whose due date has passed
  past_due_count   int  not null default 0,
  due_soon_amount  numeric(14,2) not null default 0, -- unpaid bills due today through the next 15 days
  due_soon_count   int  not null default 0,
  bills            jsonb not null default '[]'::jsonb, -- the bills themselves (first 60), shown when you click "Bills"
  more             int  not null default 0,          -- how many more than the 60 shown
  fetched_at       timestamptz not null default now()
);
alter table public.bill_dues_latest enable row level security;
drop policy if exists bill_dues_latest_read on public.bill_dues_latest;
create policy bill_dues_latest_read on public.bill_dues_latest
  for select to authenticated using (true);
-- no insert/update/delete policies: only the edge function (service role) writes here.
