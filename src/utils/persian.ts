const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'] as const;

export function toPersianDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

export function toLatinDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export function formatNumberFa(value: number): string {
  const rounded = Math.round(value);
  const abs = Math.abs(rounded);
  const formatted = new Intl.NumberFormat('fa-IR').format(abs);
  if (rounded < 0) return `−${formatted}`;
  return formatted;
}

export function formatToman(amount: number, withUnit = true): string {
  const num = formatNumberFa(amount);
  return withUnit ? `${num} تومان` : num;
}

export function formatDurationClock(totalMs: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalMs / 1000));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return toPersianDigits(`${pad(hours)}:${pad(minutes)}:${pad(seconds)}`);
}

export function formatHourMinute(hour: number, minute = 0): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return toPersianDigits(`${pad(hour)}:${pad(minute)}`);
}

export function formatDurationText(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${toPersianDigits(m)} دقیقه`;
  if (m === 0) return `${toPersianDigits(h)} ساعت`;
  return `${toPersianDigits(h)} ساعت و ${toPersianDigits(m)} دقیقه`;
}

export function formatShortHourMin(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return toPersianDigits(`${h}:${String(m).padStart(2, '0')}`);
}

export function getShamsiNow(): { date: string; time: string; full: string } {
  const now = new Date();
  return {
    date: formatShamsiDate(now.getTime()),
    time: formatShamsiTime(now.getTime()),
    full: formatShamsiDateTime(now.getTime())
  };
}

export function formatShamsiDate(ms: number): string {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(ms));
}

export function formatShamsiTime(ms: number): string {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(ms));
}

export function formatShamsiDateTime(ms: number): string {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(ms));
}

export function normalizeIranMobile(raw: string): string {
  const digits = toLatinDigits(raw).replace(/\D/g, '');
  if (digits.startsWith('00989') && digits.length === 14) return `0${digits.slice(4)}`;
  if (digits.startsWith('989') && digits.length === 12) return `0${digits.slice(2)}`;
  if (digits.startsWith('9') && digits.length === 10) return `0${digits}`;
  return digits;
}

export function generateId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
