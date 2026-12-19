import { createConnection } from 'node:net';

/**
 * A small SMTP client: EHLO, MAIL FROM, RCPT TO, DATA, QUIT.
 *
 * It exists so the email channel can be exercised against a local catcher with
 * no third-party dependency and no credential. The same call points at a real
 * relay once a sending domain exists.
 */
export interface SmtpMessage {
  host: string;
  port: number;
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string | null;
  headers?: Record<string, string>;
}

function encodeHeader(value: string): string {
  // Arabic subjects must travel as UTF-8 encoded words.
  return /^[\x20-\x7E]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

export async function sendSmtp(message: SmtpMessage): Promise<{ ok: boolean; messageId?: string; code?: string; reason?: string }> {
  const messageId = `<${Date.now()}.${Math.random().toString(36).slice(2)}@raqeem>`;
  const boundary = `raqeem-${Date.now()}`;
  const lines: string[] = [
    `From: ${message.from}`,
    `To: ${message.to}`,
    `Subject: ${encodeHeader(message.subject)}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
    ...Object.entries(message.headers ?? {}).map(([key, value]) => `${key}: ${value}`),
  ];
  if (message.html) {
    lines.push(`Content-Type: multipart/alternative; boundary="${boundary}"`, '', `--${boundary}`);
    lines.push('Content-Type: text/plain; charset=UTF-8', '', message.text, '', `--${boundary}`);
    lines.push('Content-Type: text/html; charset=UTF-8', '', message.html, '', `--${boundary}--`);
  } else {
    lines.push('Content-Type: text/plain; charset=UTF-8', '', message.text);
  }
  const data = `${lines.join('\r\n')}\r\n.\r\n`;

  return new Promise((resolve) => {
    const socket = createConnection({ host: message.host, port: message.port });
    let buffer = '';
    let step = 0;
    const fail = (reason: string) => {
      socket.destroy();
      resolve({ ok: false, code: 'smtp_error', reason });
    };
    socket.setTimeout(15000, () => fail('انتهت مهلة الاتصال بخادم البريد'));
    socket.on('error', (error) => fail(error.message));
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const reply = buffer;
      buffer = '';
      if (step === 0 && reply.startsWith('220')) {
        step = 1;
        socket.write('EHLO raqeem.local\r\n');
        return;
      }
      if (step === 1 && reply.includes('250')) {
        step = 2;
        socket.write(`MAIL FROM:<${message.from}>\r\n`);
        return;
      }
      if (step === 2 && reply.startsWith('250')) {
        step = 3;
        socket.write(`RCPT TO:<${message.to}>\r\n`);
        return;
      }
      if (step === 3 && reply.startsWith('250')) {
        step = 4;
        socket.write('DATA\r\n');
        return;
      }
      if (step === 4 && reply.startsWith('354')) {
        step = 5;
        socket.write(data);
        return;
      }
      if (step === 5 && reply.startsWith('250')) {
        socket.write('QUIT\r\n');
        socket.end();
        resolve({ ok: true, messageId });
        return;
      }
      if (reply.startsWith('4') || reply.startsWith('5')) fail(reply.trim());
    });
  });
}
