#!/bin/sh
# Drains the CRM outbox once. Installed in root's crontab, every minute:
#   * * * * * /opt/raqeem-tiktok/scripts/crm-drain.sh
# The token comes from deploy/.env, so it is never written in the crontab.
set -eu
ENV_FILE=/opt/raqeem-tiktok/deploy/.env
TOKEN=$(sed -n 's/^CRM_DRAIN_TOKEN=//p' "$ENV_FILE" | head -1)
if [ -z "${TOKEN:-}" ]; then
  echo "crm-drain: CRM_DRAIN_TOKEN missing from $ENV_FILE" >&2
  exit 1
fi
curl -sS --max-time 45 -X POST \
  -H "x-crm-drain-token: $TOKEN" \
  -H 'accept: application/json' \
  http://127.0.0.1:3201/crm/drain
echo
