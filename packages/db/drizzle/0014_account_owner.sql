-- The account has one owner. It is a column rather than a grant so the
-- approval rule can say "the owner may approve their own request" without
-- inventing a permission that also unlocks anything else.
alter table ad_accounts add column if not exists owner_subject text;

-- The demo account belongs to the demo user: the only human on this account today.
update ad_accounts
set owner_subject = 'user:demo@raqeem.sa'
where id = 'acct_ksa_demo'
  and (owner_subject is null or owner_subject = '');
