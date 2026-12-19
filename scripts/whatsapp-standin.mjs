#!/usr/bin/env node
/**
 * A stand-in for the Graph calls the connector makes, so the whole path can be
 * exercised before Meta credentials exist. It is not a mock of our code: the
 * connector, the webhook, the database and the CRM are all real; only Meta's
 * answer is local.
 *
 *   POST /{v}/{phone-id}/messages            -> a message id
 *   GET  /{v}/{waba}/message_templates       -> one APPROVED template
 *   POST /{v}/{waba}/message_templates       -> a PENDING template
 *   GET  /{v}/{media-id}                     -> a media url + mime
 *   GET  /blob                               -> four bytes of "media"
 *   GET  anything else                       -> the phone number's state
 */
import http from 'node:http';
import fs from 'node:fs';

let counter = 0;
const LOG = process.env.WA_STANDIN_LOG || '/tmp/wa-standin.log';
const PORT = Number(process.env.WA_STANDIN_PORT || 3399);
const log = (line) => fs.appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`);

http
  .createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      log(`${req.method} ${req.url} ${body}`);
      const url = String(req.url || '');
      res.setHeader('content-type', 'application/json');

      if (req.method === 'POST' && /\/message_templates$/.test(url)) {
        const parsed = JSON.parse(body || '{}');
        res.end(JSON.stringify({ id: '1234567890', status: 'PENDING', category: parsed.category }));
        return;
      }
      if (req.method === 'GET' && /\/message_templates/.test(url)) {
        res.end(
          JSON.stringify({
            data: [
              {
                id: 'tpl_hello',
                name: 'hello_world',
                language: 'en_US',
                status: 'APPROVED',
                category: 'UTILITY',
                components: [{ type: 'BODY', text: 'Hello {{1}}' }],
              },
              {
                id: 'tpl_promo',
                name: 'promo_offer',
                language: 'ar',
                status: 'REJECTED',
                category: 'MARKETING',
                rejected_reason: 'INVALID_FORMAT',
                components: [{ type: 'BODY', text: 'عرض {{1}}' }],
              },
            ],
          }),
        );
        return;
      }
      if (req.method === 'POST' && /\/messages$/.test(url)) {
        counter += 1;
        const parsed = JSON.parse(body || '{}');
        res.end(
          JSON.stringify({
            messaging_product: 'whatsapp',
            contacts: [{ input: parsed.to, wa_id: parsed.to }],
            messages: [{ id: `wamid.SANDBOX${String(counter).padStart(6, '0')}` }],
          }),
        );
        return;
      }
      if (req.method === 'GET' && /\/blob/.test(url)) {
        res.setHeader('content-type', 'image/jpeg');
        res.end(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
        return;
      }
      if (req.method === 'GET' && /\/v\d+\.\d+\/m[a-z0-9]+/i.test(url)) {
        res.end(JSON.stringify({ url: `http://wa-standin:${PORT}/blob`, mime_type: 'image/jpeg', file_size: 4 }));
        return;
      }
      if (req.method === 'GET') {
        res.end(
          JSON.stringify({
            display_phone_number: '+966 55 000 0000',
            verified_name: 'Raqeem Sandbox',
            quality_rating: 'GREEN',
            code_verification_status: 'VERIFIED',
            platform_type: 'CLOUD_API',
            name_status: 'APPROVED',
          }),
        );
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: { message: 'not found', code: 404 } }));
    });
  })
  .listen(PORT, '0.0.0.0', () => log(`listening on 0.0.0.0:${PORT}`));
