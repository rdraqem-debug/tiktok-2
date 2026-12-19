import type { CrmContact, CrmSummary } from './crm.service';

/**
 * A phone number that can be recognised and matched to a row, but not dialled.
 * The imported rows use the phone number as the name as well, so the name is
 * masked by the same rule: masking only the phone column would leave the whole
 * number sitting in the name beside it.
 */
const PHONE_LIKE = /^[+\d][\d\s()+-]{6,}$/;

export function maskPhone(value: string): string {
  const digits = value.replace(/[^\d+]/g, '');
  if (digits.length <= 6) return '•'.repeat(Math.max(digits.length, 4));
  const head = digits.slice(0, 4);
  const tail = digits.slice(-3);
  return `${head}•••${tail}`;
}

function maskName(contact: CrmContact): string {
  const looksLikeThePhone =
    contact.name.replace(/[^\d+]/g, '') === contact.phone.replace(/[^\d+]/g, '') || PHONE_LIKE.test(contact.name.trim());
  return looksLikeThePhone ? maskPhone(contact.name) : contact.name;
}

export function maskSummary(summary: CrmSummary): CrmSummary {
  return {
    ...summary,
    phonesMasked: true,
    newest: summary.newest.map((contact) => ({
      ...contact,
      name: maskName(contact),
      phone: maskPhone(contact.phone),
    })),
  };
}
