#!/usr/bin/env node
/**
 * A local SMTP catcher for the email channel: it accepts a message, writes it
 * to /tmp/mailcatcher as .eml, and serves the list over HTTP so a test can see
 * what would have been delivered. No credential, no third party.
 */
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { mkdirSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';

const SMTP_PORT = Number(process.env.MAIL_CATCHER_SMTP_PORT ?? 1025);
const HTTP_PORT = Number(process.env.MAIL_CATCHER_HTTP_PORT ?? 1026);
const DIR = process.env.MAIL_CATCHER_DIR ?? '/tmp/mailcatcher';
mkdirSync(DIR, { recursive: true });

createServer((socket) => {
  let inData = false;
  let data = '';
  let from = '';
  const rcpt = [];
  socket.write('220 raqeem-catcher ESMTP\r\n');
  socket.on('data', (chunk) => {
    const text = chunk.toString('utf8');
    if (inData) {
      data += text;
      const end = data.indexOf('\r\n.\r\n');
      if (end === -1) return;
      const body = data.slice(0, end);
      const id = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      writeFileSync(`${DIR}/${id}.eml`, `X-From: ${from}\nX-To: ${rcpt.join(',')}\n${body}\n`);
      inData = false;
      data = '';
      socket.write('250 2.0.0 Ok: queued\r\n');
      return;
    }
    for (const line of text.split('\r\n').filter(Boolean)) {
      const upper = line.toUpperCase();
      if (upper.startsWith('EHLO') || upper.startsWith('HELO')) socket.write('250-raqeem-catcher\r\n250 OK\r\n');
      else if (upper.startsWith('MAIL FROM')) {
        from = line.slice(line.indexOf(':') + 1).trim();
        socket.write('250 OK\r\n');
      } else if (upper.startsWith('RCPT TO')) {
        rcpt.push(line.slice(line.indexOf(':') + 1).trim());
        socket.write('250 OK\r\n');
      } else if (upper === 'DATA') {
        inData = true;
        socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
      } else if (upper === 'QUIT') {
        socket.write('221 Bye\r\n');
        socket.end();
      } else socket.write('250 OK\r\n');
    }
  });
}).listen(SMTP_PORT, '127.0.0.1');

createHttpServer((request, response) => {
  const files = readdirSync(DIR).filter((name) => name.endsWith('.eml')).sort();
  if (request.url?.startsWith('/messages')) {
    const body = files.slice(-50).map((name) => ({ id: name.replace('.eml', ''), raw: readFileSync(`${DIR}/${name}`, 'utf8') }));
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ count: files.length, messages: body }));
    return;
  }
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify({ count: files.length }));
}).listen(HTTP_PORT, '127.0.0.1');

console.log(`mail catcher: smtp ${SMTP_PORT}, http ${HTTP_PORT}, dir ${DIR}`);
