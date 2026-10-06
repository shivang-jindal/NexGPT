export function normalizePhone(input: string): string {
  if (!input) return '';
  const s = input.trim();
  const hasPlus = s.startsWith('+');
  const digits = s.replace(/\D/g, '');
  if (hasPlus) return '+' + digits;
  if (digits.startsWith('91') && digits.length === 12) return '+' + digits;
  if (digits.length === 10) return '+91' + digits;
  return '+' + digits;
}

export function isValidE164(phone: string): boolean {
  const p = normalizePhone(phone);
  return /^\+[1-9]\d{7,14}$/.test(p);
}

export function formatDisplay(phone: string): string {
  const p = normalizePhone(phone);
  if (!p.startsWith('+91')) return p;
  const d = p.slice(3);
  return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
}
