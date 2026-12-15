import { Routes } from '@angular/router';

import { DEPARTMENTS } from './core/departments';
import { BookPage } from './pages/book/book.page';
import { DepartmentPage } from './pages/department/department.page';
import { HomePage } from './pages/home/home.page';
import { PassPage } from './pages/pass/pass.page';
import { ProductsPage } from './pages/products/products.page';
import { HOME_SEO, PASS_SEO } from './core/seo.service';

export const routes: Routes = [
  { path: '', component: HomePage, title: HOME_SEO.title },
  // One route per department (not one parametrised route) so moving between departments
  // always builds the page from scratch: its scroll triggers and videos start clean.
  ...DEPARTMENTS.map((d) => ({
    path: d.slug,
    component: DepartmentPage,
    title: d.seoTitle,
    data: { slug: d.slug },
  })),
  // Online booking (talks to the backend, so it is only rendered in the browser).
  { path: 'book', component: BookPage, title: 'احجز موعدك | فورتو' },
  { path: 'products', component: ProductsPage, title: 'المنتجات | فورتو' },
  // Forto Pass landing page for ads: stands alone, without the site's navbar and footer.
  { path: 'pass', component: PassPage, title: PASS_SEO.title },
  { path: '**', redirectTo: '' },
];
