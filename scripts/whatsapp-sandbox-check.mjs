#!/usr/bin/env node
/**
 * Proves the WhatsApp connector before Meta credentials exist.
 *
 *   WA_BASE=http://127.0.0.1:3205 WA_SECRET=<WHATSAPP_APP_SECRET> \
 *   WA_VERIFY=<WHATSAPP_VERIFY_TOKEN> WA_RELAY=<WHATSAPP_RELAY_TOKEN> \
 *   WA_PHONE_ID=<WHATSAPP_PHONE_NUMBER_ID> WA_FROM=<a number in WHATSAPP_TEST_RECIPIENTS> \
 *   node scripts/whatsapp-sandbox-check.mjs
 *
 * Run it against an API container started with WHATSAPP_GRAPH_BASE_URL pointing
 * at scripts/whatsapp-standin.mjs. Everything except Meta's answer is the real
 * code: the signature check, the store, the CRM event, the status callbacks.
 */
import crypto from 'node:crypto';

const BASE = process.env.WA_BASE || 'http://127.0.0.1:3205';
const SECRET = process.env.WA_SECRET || '';
const VERIFY = process.env.WA_VERIFY || '';
const RELAY = process.env.WA_RELAY || '';
const FROM = process.env.WA_FROM || '';
const PHONE_ID = process.env.WA_PHONE_ID || '';
const suffix = Date.now();

if (!SECRET || !VERIFY || !RELAY || !FROM) {
  console.error('WA_SECRET, WA_VERIFY, WA_RELAY and WA_FROM are required');
  process.exit(2);
}

const sign = (body) => 'sha256=' + crypto.createHmac('sha256', SECRET).update(body).digest('hex');
const results = [];
const note = (name, ok, detail) => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} :: ${detail}`);
};

async function post(path, payload, { signed = true, token = null } = {}) {
  const body = JSON.stringify(payload);
  const headers = { 'content-type': 'application/json' };
  if (signed) headers['x-hub-signature-256'] = sign(body);
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${BASE}${path}`, { method: 'POST', headers, body });
  return { status: response.status, body: await response.text() };
}

const envelope = (value) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'sandbox', changes: [{ field: 'messages', value }] }],
});

const handshake = await fetch(
  `${BASE}/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(VERIFY)}&hub.challenge=challenge-xyz`,
);
note('GET webhook handshake', handshake.status === 200 && (await handshake.text()) === 'challenge-xyz', `status ${handshake.status}`);

const wrong = await fetch(`${BASE}/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=x`);
note('handshake with wrong token refused', wrong.status === 403, `status ${wrong.status}`);

const inbound = envelope({
  messaging_product: 'whatsapp',
  metadata: { display_phone_number: '966550000000', phone_number_id: PHONE_ID },
  contacts: [{ profile: { name: 'اختبار' }, wa_id: FROM }],
  messages: [
    {
      from: FROM,
      id: `wamid.SANDBOXIN${suffix}`,
      timestamp: String(Math.floor(Date.now() / 1000)),
      type: 'text',
      text: { body: 'رسالة اختبار داخلية' },
    },
  ],
});
const first = await post('/whatsapp/webhook', inbound);
note('signed inbound accepted', first.status === 200 && /"stored":1/.test(first.body), `${first.status} ${first.body.slice(0, 120)}`);

const again = await post('/whatsapp/webhook', inbound);
note('redelivery ignored', again.status === 200 && /duplicate/.test(again.body), `${again.status}`);

const forged = await fetch(`${BASE}/whatsapp/webhook`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=' + '0'.repeat(64) },
  body: JSON.stringify(inbound).replace('اختبار', 'تحريف'),
});
note('forged signature refused', forged.status === 401, `status ${forged.status}`);

const send = await post('/whatsapp/relay/messages', { to: FROM, text: 'رد عبر الموصّل' }, { signed: false, token: RELAY });
const sent = JSON.parse(send.body || '{}');
note('relay send accepted', send.status === 200 && sent.ok === true, `${send.status} id ${sent.providerMessageId}`);

const noToken = await post('/whatsapp/relay/messages', { to: FROM, text: 'x' }, { signed: false });
note('relay without token refused', noToken.status === 401, `status ${noToken.status}`);

for (const status of ['sent', 'delivered', 'read']) {
  const payload = envelope({
    messaging_product: 'whatsapp',
    metadata: { display_phone_number: '966550000000', phone_number_id: PHONE_ID },
    statuses: [{ id: sent.providerMessageId, status, timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: FROM }],
  });
  const res = await post('/whatsapp/webhook', payload);
  note(`status callback ${status}`, res.status === 200, `status ${res.status}`);
}

const template = await post('/whatsapp/relay/messages', { to: FROM, template: { name: 'hello_world', language: 'ar' } }, { signed: false, token: RELAY });
const templateBody = JSON.parse(template.body || '{}');
note('relay template accepted', template.status === 200 && templateBody.ok === true, `${template.status} id ${templateBody.providerMessageId}`);

const refused = await post('/whatsapp/relay/messages', { to: '966500001111', text: 'x' }, { signed: false, token: RELAY });
note('sandbox recipient guard', refused.status === 502, `${refused.status}`);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${failed} failed of ${results.length}`);
process.exit(failed === 0 ? 0 : 1);
