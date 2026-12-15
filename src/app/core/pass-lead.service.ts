import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, timeout } from 'rxjs';

import { injectIsBrowser } from './platform';
import { whatsappLink } from './site.config';

/**
 * Where Forto Pass sign-ups are sent (a webhook such as Make/Zapier/n8n, or a Forto API route).
 * While it is null the lead only travels by WhatsApp. The body posted is a `PassLead` as JSON.
 */
export const PASS_LEAD_ENDPOINT: string | null = null;

/** Ad attribution parameters kept from the landing URL. */
const ATTRIBUTION_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid'] as const;

export interface PassLeadInput {
  name: string;
  /** Egyptian mobile number, normalised to 01XXXXXXXXX. */
  phone: string;
  carBrand: string;
  carModel: string;
  planName: string;
  /** Price for the plan's period, EGP; null when no Loya plan was loaded. */
  price: number | null;
  /** "سنة", "شهر", ... */
  period: string | null;
  /** Loya plan id; null for the prerendered fallback plan. */
  planId: number | null;
  /** Order number of the pending subscription Loya opened; null when there is none. */
  orderId: string | null;
}

export interface PassLead extends PassLeadInput {
  source: 'forto-pass-landing';
  offer: 'founding-members';
  createdAt: string;
  pageUrl: string | null;
  attribution: Record<string, string>;
}

export interface PassLeadResult {
  /** True once the endpoint accepted the lead; false when there is no endpoint or it failed. */
  stored: boolean;
  lead: PassLead;
}

/** Arabic-keyboard digits (٠١٢…) as 0123…. */
export function latinDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** Any way an Egyptian mobile is typed (+20 10…, 0020…, 010 1234 5678) as 01XXXXXXXXX, or null. */
export function normalizeEgyptianMobile(raw: string): string | null {
  const digits = latinDigits(raw).replace(/[\s\-().]/g, '').replace(/^\+/, '').replace(/^00/, '');
  const match = /^(?:20)?0?(1[0125]\d{8})$/.exec(digits);
  return match ? `0${match[1]}` : null;
}

/**
 * Sends Forto Pass sign-ups. Today a lead reaches Forto as a WhatsApp message the visitor sends;
 * set `PASS_LEAD_ENDPOINT` to also post it to a webhook or the Forto API, nothing else changes.
 */
@Injectable({ providedIn: 'root' })
export class PassLeadService {
  private readonly http = inject(HttpClient);
  private readonly isBrowser = injectIsBrowser();

  build(input: PassLeadInput): PassLead {
    return {
      ...input,
      source: 'forto-pass-landing',
      offer: 'founding-members',
      createdAt: new Date().toISOString(),
      pageUrl: this.isBrowser ? location.href : null,
      attribution: this.attribution(),
    };
  }

  /** Never fails: a lead that could not be stored still went out by WhatsApp. */
  submit(lead: PassLead): Observable<PassLeadResult> {
    if (!PASS_LEAD_ENDPOINT || !this.isBrowser) return of({ stored: false, lead });
    return this.http.post(PASS_LEAD_ENDPOINT, lead).pipe(
      timeout(10000),
      map(() => ({ stored: true, lead })),
      catchError(() => of({ stored: false, lead })),
    );
  }

  whatsappUrl(lead: PassLeadInput): string {
    const lines = [
      lead.orderId
        ? 'مرحباً فورتو، سجّلت طلب اشتراك *Forto Pass* (عرض الأعضاء المؤسسين) وعايز أأكده.'
        : 'مرحباً فورتو، عايز أحجز اشتراك *Forto Pass* (عرض الأعضاء المؤسسين).',
      '',
      ...(lead.orderId ? [`*رقم الطلب:* #${lead.orderId}`] : []),
      lead.price != null
        ? `*الاشتراك:* ${lead.planName} - ${new Intl.NumberFormat('en-US').format(lead.price)} ج.م / ${lead.period}`
        : `*الاشتراك:* ${lead.planName}`,
      ...(lead.name ? [`*الاسم:* ${lead.name}`] : []),
      ...(lead.phone ? [`*الموبايل:* ${lead.phone}`] : []),
      ...(lead.carBrand || lead.carModel ? [`*العربية:* ${[lead.carBrand, lead.carModel].filter(Boolean).join(' ')}`] : []),
      '',
      'محتاج أعرف أقرب ميعاد للتفعيل في الفرع.',
    ];
    return whatsappLink(lines.join('\n'));
  }

  private attribution(): Record<string, string> {
    if (!this.isBrowser) return {};
    const params = new URLSearchParams(location.search);
    const out: Record<string, string> = {};
    for (const key of ATTRIBUTION_KEYS) {
      const value = params.get(key);
      if (value) out[key] = value.slice(0, 200);
    }
    return out;
  }
}
