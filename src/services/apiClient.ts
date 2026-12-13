import type { User } from 'firebase/auth';

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_RELATIVE_ASSET_RE = /^\/(?:src\/)?assets\/[a-zA-Z0-9._/-]+$/;

export function sanitizeSafeImageSrc(src?: string | null): string | undefined {
  if (!src || typeof src !== 'string') return undefined;
  const trimmed = src.trim();
  if (!trimmed) return undefined;

  if (SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }

  if (SAFE_RELATIVE_ASSET_RE.test(trimmed) && !trimmed.includes('..')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }

  return undefined;
}

export interface ApiRequestResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

export async function authorizedApiRequest<T>(options: {
  url: string;
  user: User;
  method?: 'GET' | 'POST';
  body?: unknown;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ApiRequestResult<T>> {
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 15_000;
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const token = await options.user.getIdToken();
    if (controller.signal.aborted) {
      return {
        ok: false,
        status: 408,
        error: 'Request timed out or was cancelled.',
      };
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (options.method === 'POST' || options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(options.url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const parsed = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: parsed.error || `Request failed (${res.status})`,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: parsed,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        status: 408,
        error: 'Request timed out or was cancelled.',
      };
    }
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Network error.',
    };
  } finally {
    globalThis.clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}
