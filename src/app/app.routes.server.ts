import { RenderMode, ServerRoute } from '@angular/ssr';

import { DEPARTMENTS } from './core/departments';

/**
 * Static site generation: every real page is rendered to its own HTML file at build time
 * ("/", "/car-care", "/service", "/protection"), each with its own title and head tags.
 * Anything else is not a page: it falls back to the client-rendered shell (index.csr.html).
 */
export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },
  ...DEPARTMENTS.map((d): ServerRoute => ({ path: d.slug, renderMode: RenderMode.Prerender })),
  { path: 'book', renderMode: RenderMode.Client },
  { path: 'products', renderMode: RenderMode.Client },
  // Ad traffic lands here: a static page paints before any JavaScript runs, with FALLBACK_PLAN
  // from pass.data.ts. The browser then loads the plan from Loya and, for a signed-in member,
  // the member portal (the token lives in localStorage, so the server never sees it).
  { path: 'pass', renderMode: RenderMode.Prerender },
  { path: '**', renderMode: RenderMode.Client },
];
