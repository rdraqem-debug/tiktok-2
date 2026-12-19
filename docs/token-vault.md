# Token vault

Access tokens for ad accounts live in Vault, never in Postgres and never in a log line.

## What is stored where

| Place | What |
| --- | --- |
| Vault transit engine (`raqeem-ad-accounts`) | The encryption key. Plaintext tokens are encrypted with it. |
| `ad_account_credentials.ciphertext_hash` | A hash that lets us match a stored credential without decrypting it. |
| `ad_account_credentials.vault_path` | Where the ciphertext lives. |
| Application memory | The plaintext, only inside a lease callback, only for the duration of one call. |
| Logs | `[redacted]`. The pino redaction list covers our field names and TikTok's payload keys. |
| HTTP responses | Never. There is no endpoint that returns a token. |

## Lease-style access

```ts
const lease = vault.issueLease(ciphertext, 60_000);
const campaigns = await lease.use((token) => client.listCampaigns(adAccountId, token));
```

The lease has an expiry, and `use()` refuses to decrypt after it. Nothing hands the plaintext back to the caller, so a token cannot drift into a response object or a log statement.

## Rotation

`ad_account_credentials.rotated_at` and `last_used_at` exist so rotation can be driven from the database. Rotating means: write the new ciphertext, update `ciphertext_hash` and `key_version`, set `rotated_at`, and keep the old row until the next successful call.
