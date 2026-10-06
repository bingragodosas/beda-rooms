-- BeDa Rooms — UPDATE 2026-10 (v1.2.0): NO MIGRATION NEEDED
-- ============================================================
-- Run this ONLY if you want to verify. Nothing below changes or deletes
-- your tenants — your existing renters in Supabase are kept as-is.
--
-- WHY no migration?
--   All tenants / payments / settings (incl. NEW fields: status,
--   moveOutDate, paymentMethod, settings.tin) live inside ONE jsonb blob:
--     public.rental_data.data = { tenants: [], payments: {}, settings: {} }
--   New fields are just extra JSON keys. Old rows load fine (code treats
--   missing status as "active", missing tin as "", missing paymentMethod
--   as "Cash"). No ALTER TABLE needed for the app to work.
--
-- WHAT CHANGED in v1.2.0 (code-only):
--   1) Admin Payments → "Mark paid" now has "Paid through" (Cash/GCash/Maya/
--      Bank Transfer/Check) and saves it as payments[tid][period].paymentMethod.
--      It prints on the Official Receipt ("paid through GCash") and in the
--      Monthly Income Summary (GCash totals).
--   2) Previous renters: tenant objects may now carry
--        status: "active" | "moved-out",  moveOutDate: "YYYY-MM-DD"
--      Kept inside the same blob for renter history + past income reference.
--   3) Twice-a-month billing now starts the FIRST FULL MONTH after move-in
--      (e.g. Dec 8, 2025 move-in → first dues Jan 15 & Jan 30, no Dec 15 due).
--   4) Settings may now carry settings.tin (prints on every Official Receipt
--      header + Monthly Income proof).
--   5) New Monthly Income Summary is computed live from paid records —
--      no new table needed.
--
-- HOW TO RUN: Supabase Dashboard → SQL Editor → New query → paste → Run.
-- Every statement below is read-only (SELECT) except the optional backfill
-- at the bottom, which is commented out. Safe to run twice.
-- ============================================================

-- 1) Verify your backend still has your tenants (nothing was wiped) --------
select
  user_id,
  jsonb_array_length(coalesce(data->'tenants', '[]'::jsonb)) as tenant_count,
  (select count(*) from jsonb_each(coalesce(data->'payments', '{}'::jsonb))) as payment_ledgers,
  data->'settings'->>'landlordName' as landlord,
  data->'settings'->>'tin' as tin,
  updated_at
from public.rental_data;

-- 2) List tenants currently stored (active vs previous) --------------------
select
  t->>'name' as name,
  t->>'room' as room,
  coalesce(t->>'status', 'active') as status,
  t->>'moveInDate' as move_in,
  t->>'moveOutDate' as move_out,
  t->>'paymentFrequency' as schedule
from public.rental_data r,
     jsonb_array_elements(coalesce(r.data->'tenants', '[]'::jsonb)) t
order by 1;

-- 3) Payments that already record a method (e.g. paid through GCash) -------
select
  (t->>'name') as tenant,
  period_key,
  rec->>'paidDate' as paid_date,
  rec->>'amountPaid' as amount_paid,
  coalesce(rec->>'paymentMethod', '(not set — treated as Cash)') as paid_through
from public.rental_data r,
     jsonb_array_elements(coalesce(r.data->'tenants', '[]'::jsonb)) t,
     jsonb_each(coalesce(r.data->'payments', '{}'::jsonb)) ledgers(tenant_id, ledger),
     jsonb_each(ledgers.ledger) periods(period_key, rec)
where (t->>'id') = ledgers.tenant_id
  and rec->>'status' = 'paid'
order by paid_date desc
limit 100;

-- 4) Monthly income check (mirrors the app's Monthly Income Summary) -------
-- Change the month below to the one you want to verify, e.g. '2026-01'.
with paid as (
  select rec->>'paidDate' as paid_date,
         (rec->>'amountPaid')::numeric as amount,
         coalesce(rec->>'paymentMethod', 'Cash') as method
  from public.rental_data r,
       jsonb_each(coalesce(r.data->'payments', '{}'::jsonb)) ledgers(tenant_id, ledger),
       jsonb_each(ledgers.ledger) periods(period_key, rec)
  where rec->>'status' = 'paid'
)
select substr(paid_date, 1, 7) as month,
       count(*) as payments,
       sum(amount) as total,
       sum(case when method = 'GCash' then amount else 0 end) as gcash_total
from paid
where paid_date is not null
group by 1
order by 1 desc;

-- ============================================================
-- OPTIONAL backfill (leave commented unless you want it):
-- If you want every OLD paid record without a method to explicitly say
-- "Cash" (cosmetic only — the app already treats missing as Cash),
-- uncomment and run the block below. It touches ONLY payment records,
-- never tenants.
-- ============================================================
-- update public.rental_data r set data = (
--   select jsonb_set(
--     r.data, '{payments}',
--     (select jsonb_object_agg(tid, new_ledger)
--      from (
--        select tid,
--               (select jsonb_object_agg(pkey,
--                       case when (rec->>'status' = 'paid' and rec->>'paymentMethod' is null)
--                            then rec || '{"paymentMethod":"Cash"}'::jsonb
--                            else rec end)
--                from jsonb_each(ledger) as p(pkey, rec)) as new_ledger
--        from jsonb_each(coalesce(r.data->'payments', '{}'::jsonb)) as l(tid, ledger)
--      ) s),
--     true)
-- );
