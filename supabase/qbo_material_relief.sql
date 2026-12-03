-- Material relief: posts QuickBooks inventory adjustments from Material Summary files, with a log so nothing is posted twice.
-- Run once in Supabase > SQL Editor (after qbo_multi_setup.sql). Safe to run more than once.

-- One row per adjustment posted to QuickBooks (each relief file posts a lumber one and a plates one).
create table if not exists public.relief_log (
  id           bigint generated always as identity primary key,
  realm_id     text not null,                        -- the QuickBooks company
  company_key  text not null default 'alltruss',
  env          text,
  doc_number   text not null,                        -- the reference number in QuickBooks, e.g. 26-091076RT-L
  qbo_id       text,                                 -- QuickBooks' own id for the adjustment
  kind         text not null,                        -- 'lumber' or 'plates'
  file_key     text not null,                        -- fingerprint of the Material Summary file
  job_number   text,
  account_num  text,                                 -- 51005 lumber, 51010 plates
  txn_date     date,
  lines        jsonb not null default '[]'::jsonb,   -- item, quantity change
  status       text not null default 'posted',       -- 'posted' or 'deleted'
  created_by   uuid,
  created_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  deleted_by   uuid
);
-- the same file or the same reference number can't be live twice (a deleted one can be posted again)
create unique index if not exists relief_log_posted_doc  on public.relief_log (realm_id, doc_number) where status = 'posted';
create unique index if not exists relief_log_posted_file on public.relief_log (realm_id, file_key, kind) where status = 'posted';
alter table public.relief_log enable row level security;
drop policy if exists relief_log_read on public.relief_log;
create policy relief_log_read on public.relief_log for select to authenticated using (true);

-- Which lengths are stocked (from the Inventory workbook: beginning or ending balance above zero).
create table if not exists public.relief_stocked (
  company_key text not null default 'alltruss',
  base        text not null,                         -- e.g. 2x4 SP No.3
  length_ft   int  not null,
  beginning   numeric not null default 0,
  ending      numeric not null default 0,
  source      text,                                  -- the workbook it came from
  loaded_at   timestamptz not null default now(),
  primary key (company_key, base, length_ft)
);
alter table public.relief_stocked enable row level security;
drop policy if exists relief_stocked_read on public.relief_stocked;
create policy relief_stocked_read on public.relief_stocked for select to authenticated using (true);
-- no insert/update/delete policies: only the qbo edge function (service role) writes to either table.
