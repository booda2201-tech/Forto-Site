import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';

/**
 * Reading Loya responses. The OpenAPI file documents no response bodies, so they are read loosely:
 * PascalCase or camelCase keys, and the payload either bare or wrapped in { data } / { result } /
 * { value } / { items } / { payload }.
 */

export type Json = Record<string, unknown>;

export function isObject(value: unknown): value is Json {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function camelKeys<T>(value: unknown): T {
  if (Array.isArray(value)) return value.map((v) => camelKeys(v)) as T;
  if (!isObject(value)) return value as T;
  const out: Json = {};
  for (const [k, v] of Object.entries(value)) out[k.charAt(0).toLowerCase() + k.slice(1)] = camelKeys(v);
  return out as T;
}

const ENVELOPES = ['data', 'result', 'value', 'items', 'payload'];

export function unwrap(body: unknown): unknown {
  let current = camelKeys<unknown>(body);
  for (let depth = 0; depth < 3 && isObject(current); depth++) {
    const inner = ENVELOPES.map((k) => (current as Json)[k]).find((v) => v != null);
    if (inner === undefined) break;
    current = inner;
  }
  return current;
}

export function asArray<T = Json>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (isObject(value)) {
    const inner = ENVELOPES.map((k) => value[k]).find(Array.isArray);
    if (inner) return inner as T[];
  }
  return [];
}

// Field readers: the first key that has a value wins. A key may be a path ("plan.nameAr").

function at(obj: unknown, path: string): unknown {
  let current: unknown = obj;
  for (const part of path.split('.')) {
    if (!isObject(current)) return undefined;
    current = current[part];
  }
  return current;
}

export function pick(obj: unknown, ...keys: string[]): unknown {
  for (const key of keys) {
    const v = at(obj, key);
    if (v != null && v !== '') return v;
  }
  return undefined;
}

export function str(obj: unknown, ...keys: string[]): string | null {
  const v = pick(obj, ...keys);
  if (typeof v === 'string') return v.trim() || null;
  if (typeof v === 'number') return String(v);
  return null;
}

export function num(obj: unknown, ...keys: string[]): number | null {
  const v = pick(obj, ...keys);
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return null;
}

export function bool(obj: unknown, ...keys: string[]): boolean | null {
  const v = pick(obj, ...keys);
  if (typeof v === 'boolean') return v;
  if (v === 'true' || v === 1) return true;
  if (v === 'false' || v === 0) return false;
  return null;
}

/** An ISO date string, or null for missing / unparseable / .NET's "0001-01-01". */
export function date(obj: unknown, ...keys: string[]): string | null {
  const v = str(obj, ...keys);
  if (!v || v.startsWith('0001-')) return null;
  return Number.isNaN(Date.parse(v)) ? null : v;
}

/** The JWT anywhere in an auth response ({ token }, { data: { accessToken } }, ...). */
export function findToken(body: unknown, depth = 0): string | null {
  if (typeof body === 'string') return body.split('.').length === 3 ? body : null;
  if (!isObject(body) || depth > 3) return null;
  for (const [k, v] of Object.entries(body)) {
    if (typeof v === 'string' && /^(token|accessToken|access_token|jwt|jwtToken|bearerToken)$/i.test(k) && v) return v;
  }
  for (const v of Object.values(body)) {
    const found = findToken(v, depth + 1);
    if (found) return found;
  }
  return null;
}

// Errors ----------------------------------------------------------------------------------------------

export function isUnauthorized(err: unknown): boolean {
  return err instanceof HttpErrorResponse && err.status === 401;
}

/** Text the server put in an error body: ProblemDetails, ModelState, Identity errors, { message }, or plain text. */
function serverText(body: unknown): string | null {
  if (typeof body === 'string') {
    const text = body.trim();
    return text && !text.startsWith('<') && text.length <= 300 ? text : null;
  }
  if (Array.isArray(body)) {
    const parts = body.map((e) => (typeof e === 'string' ? e : str(e, 'description', 'Description', 'message', 'Message', 'errorMessage'))).filter(Boolean);
    return parts.length ? parts.join(' — ') : null;
  }
  if (!isObject(body)) return null;

  const errors = body['errors'] ?? body['Errors'];
  if (Array.isArray(errors)) {
    const text = serverText(errors);
    if (text) return text;
  } else if (isObject(errors)) {
    const parts = Object.values(errors).flatMap((v) => (Array.isArray(v) ? v : [v])).filter((v): v is string => typeof v === 'string');
    if (parts.length) return parts.join(' — ');
  }

  const direct = str(body, 'message', 'Message', 'error', 'Error', 'detail', 'Detail', 'errorMessage', 'title', 'Title');
  if (direct && !/^One or more validation errors occurred/i.test(direct)) return direct;

  const nested = body['data'] ?? body['result'];
  return nested ? serverText(nested) : direct;
}

/** The server's own words about a failed call, if it sent any. */
export function loyaServerMessage(err: unknown): string | null {
  return err instanceof HttpErrorResponse ? serverText(err.error) : null;
}

/**
 * What to tell the visitor about a failed call: the server's own message when it sent one,
 * otherwise a plain Arabic sentence for the kind of failure.
 */
export function loyaErrorMessage(err: unknown, fallback = 'حصلت مشكلة، جرّب تاني.'): string {
  if (err instanceof TimeoutError) return 'السيرفر اتأخر في الرد. اتأكد من النت وجرّب تاني.';
  if (!(err instanceof HttpErrorResponse)) return err instanceof Error && err.message ? err.message : fallback;
  if (err.status === 0) return 'مش قادرين نوصل للسيرفر دلوقتي. اتأكد من النت وجرّب تاني.';

  const text = serverText(err.error);
  if (text) return text;
  if (err.status === 401) return 'لازم تسجّل دخولك الأول.';
  if (err.status === 403) return 'الحساب ده مش مسموح له بالعملية دي.';
  if (err.status === 404) return 'المطلوب مش موجود على السيرفر.';
  if (err.status >= 500) return 'حصلت مشكلة في السيرفر. جرّب كمان شوية.';
  return fallback;
}
