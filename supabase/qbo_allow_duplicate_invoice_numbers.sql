-- Let the same invoice number be logged more than once (different customers can reuse a number).
-- Run once in the Supabase SQL editor.
alter table public.qbo_invoice_log drop constraint if exists qbo_invoice_log_realm_id_doc_number_key;
create index if not exists qbo_invoice_log_doc_idx on public.qbo_invoice_log (realm_id, doc_number);
