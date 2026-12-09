const nf = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('en-KE', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const nf3 = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 3 });

export const kes = (value: string | number) => `KES ${nf.format(Number(value))}`;
export const price = (value: string | number) => nf2.format(Number(value));
export const kg = (value: string | number) => `${nf3.format(Number(value))} kg`;
export const num = (value: string | number) => nf.format(Number(value));

export function when(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-KE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function day(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function ago(iso: string): string {
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ago`;
}

export function until(iso: string): string {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
  if (seconds <= 0) return 'expired';
  if (seconds < 3600) return `${Math.ceil(seconds / 60)} min left`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h left`;
  return `${Math.floor(seconds / 86400)} d left`;
}

/** Local numbers like 0712 345 678 are what people type. The API accepts them as they are. */
export const looksLikePhone = (value: string) => /^(\+?254|0)[17]\d{8}$/.test(value.replace(/[\s-]/g, ''));
