-- 0023a: double opt-in for email addresses.
--
-- A form claim leaves contact_addresses.verified_at null, and until now only an
-- operator attestation could set it. This is the other way: a single-use token
-- sent to the address, and the click that proves the address is really theirs.

create table if not exists email_confirmations (
  id            text primary key,
  ad_account_id text not null,
  contact_key   text not null,
  address       text not null,
  token_hash    text not null unique,
  expires_at    timestamptz not null,
  used_at       timestamptz,
  created_by    text not null,
  created_at    timestamptz not null default now()
);
create index if not exists email_confirmations_address_idx on email_confirmations (address, created_at desc);
