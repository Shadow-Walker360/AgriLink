/** Normalises Kenyan numbers (0712 345 678, 254712345678, +254712345678) to E.164. Returns null if invalid. */
export function normaliseKenyanPhone(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, '');
  let national: string;
  if (/^\+254[17]\d{8}$/.test(digits)) national = digits.slice(4);
  else if (/^254[17]\d{8}$/.test(digits)) national = digits.slice(3);
  else if (/^0[17]\d{8}$/.test(digits)) national = digits.slice(1);
  else return null;
  return `+254${national}`;
}
