import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import {
  ApiBranch,
  ApiEnvelope,
  ApiProduct,
  ApiVehicle,
  Availability,
  AuthResult,
  BookingInput,
  RegisterInput,
  VehicleInput,
  VehicleType,
  ApiUser,
} from './forto-api.models';

/**
 * In the browser the site calls its own origin (`/api/...`). The dev server and Vercel forward that
 * to the backend, because the backend does not allow cross-origin requests from the browser.
 */
export const API_BASE = '/api';

/** The backend itself. Only files it hosts (product images) are loaded from it directly. */
export const BACKEND_ORIGIN = 'https://alhendalcompany-001-site12.jtempurl.com';

/** The readable message of a failed call: the backend's own Arabic text when it sent one. */
export function apiErrorMessage(err: unknown, fallback = 'حصلت مشكلة، حاول تاني.'): string {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as Partial<ApiEnvelope<unknown>> | string | null;
    if (body && typeof body === 'object' && typeof body.error === 'string' && body.error) return body.error;
    if (err.status === 0) return 'مفيش اتصال بالخادم دلوقتي. جرّب كمان شوية.';
    if (err.status >= 500) return 'الخادم مشغول دلوقتي. جرّب كمان شوية.';
  }
  return fallback;
}

@Injectable({ providedIn: 'root' })
export class FortoApi {
  private readonly http = inject(HttpClient);

  private unwrap<T>(source: Observable<ApiEnvelope<T>>): Observable<T> {
    return source.pipe(map((r) => r.data));
  }

  // Public ---------------------------------------------------------------------------------

  branches(): Observable<ApiBranch[]> {
    return this.unwrap(this.http.get<ApiEnvelope<ApiBranch[]>>(`${API_BASE}/branches`));
  }

  products(): Observable<ApiProduct[]> {
    return this.unwrap(this.http.get<ApiEnvelope<ApiProduct[]>>(`${API_BASE}/products`));
  }

  vehicleTypes(): Observable<VehicleType[]> {
    return this.unwrap(this.http.get<ApiEnvelope<VehicleType[]>>(`${API_BASE}/vehicle-types`));
  }

  /** One day's time slots (time-slot centers) or a run of days (day-booking centers). */
  availability(
    centerId: number,
    query: { date?: string; from?: string; to?: string; serviceIds: number[] },
  ): Observable<Availability> {
    let params = new HttpParams();
    if (query.date) params = params.set('date', query.date);
    if (query.from) params = params.set('from', query.from);
    if (query.to) params = params.set('to', query.to);
    for (const id of query.serviceIds) params = params.append('serviceIds', id);
    return this.unwrap(
      this.http.get<ApiEnvelope<Availability>>(`${API_BASE}/centers/${centerId}/availability`, { params }),
    );
  }

  // Account --------------------------------------------------------------------------------

  register(input: RegisterInput): Observable<AuthResult> {
    return this.unwrap(this.http.post<ApiEnvelope<AuthResult>>(`${API_BASE}/auth/register`, input));
  }

  login(identifier: string, password: string): Observable<AuthResult> {
    return this.unwrap(this.http.post<ApiEnvelope<AuthResult>>(`${API_BASE}/auth/login`, { identifier, password }));
  }

  me(): Observable<ApiUser> {
    return this.unwrap(this.http.get<ApiEnvelope<ApiUser>>(`${API_BASE}/auth/me`));
  }

  // Signed in ------------------------------------------------------------------------------

  vehicles(): Observable<ApiVehicle[]> {
    return this.unwrap(this.http.get<ApiEnvelope<ApiVehicle[]>>(`${API_BASE}/vehicles`));
  }

  addVehicle(input: VehicleInput): Observable<ApiVehicle> {
    return this.unwrap(this.http.post<ApiEnvelope<ApiVehicle>>(`${API_BASE}/vehicles`, input));
  }

  /** Returns whatever the backend sends back for the new booking (shape is not documented). */
  book(input: BookingInput): Observable<Record<string, unknown> | null> {
    return this.unwrap(this.http.post<ApiEnvelope<Record<string, unknown> | null>>(`${API_BASE}/bookings`, input));
  }
}
