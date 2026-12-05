-- Fix the phone constraint created by migration 011.
-- The previous version escaped the plus sign twice, rejecting normalized numbers.

alter table public.customer_accounts
  drop constraint if exists customer_accounts_phone_check;

alter table public.customer_accounts
  add constraint customer_accounts_phone_check
  check (phone ~ '^\+[0-9]{11,15}$');
