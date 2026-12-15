export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(
  url: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { detail: text };
    }
  }

  if (!res.ok) {
    const obj = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
    const detail = obj.detail ? String(obj.detail) : `Request failed (${res.status})`;
    const code = obj.code ? String(obj.code) : undefined;
    throw new ApiError(res.status, detail, code);
  }

  return data as T;
}

export function formatINR(amount: number): string {
  const val = Number.isFinite(amount) ? amount : 0;
  return `₹${val.toLocaleString('en-IN', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatOrderStatus(status: string): { label: string; colorClass: string } {
  switch (status) {
    case 'pending':
      return { label: 'Received', colorClass: 'text-amber-400' };
    case 'accepted':
      return { label: 'Accepted', colorClass: 'text-sky-400' };
    case 'preparing':
      return { label: 'Preparing', colorClass: 'text-sky-400' };
    case 'ready':
      return { label: 'Ready to serve', colorClass: 'text-[#DEC086]' };
    case 'served':
      return { label: 'Served', colorClass: 'text-emerald-400' };
    case 'cancelled':
      return { label: 'Cancelled', colorClass: 'text-red-400' };
    default:
      return { label: status, colorClass: 'text-zinc-400' };
  }
}

export function formatShortDate(sqliteUtc: string | null | undefined): string {
  if (!sqliteUtc) return '—';
  const iso = sqliteUtc.includes('T') ? sqliteUtc : sqliteUtc.replace(' ', 'T') + 'Z';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return sqliteUtc;
  return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatRelativeTime(sqliteUtc: string): string {
  if (!sqliteUtc) return '';
  const iso = sqliteUtc.includes('T') ? sqliteUtc : sqliteUtc.replace(' ', 'T') + 'Z';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return sqliteUtc;
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return mins > 0 ? `${hrs}h ${mins}m ago` : `${hrs}h ago`;
}
