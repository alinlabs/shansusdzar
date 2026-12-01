import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_SITE_ORIGIN,
  DEFAULT_SITE_ORIGIN,
  PUBLIC_SITE_ORIGIN,
  getRuntimeSiteOrigin,
  isAdminSubdomainHost,
  isPublicCustomDomainHost,
  normalizeSiteOrigin,
  resolveAdminPanelHref,
  resolvePublicHomeHref,
} from '../../src/lib/site-url';

test('normalizeSiteOrigin normalizes domains cleanly and defaults to shansusdzar.com', () => {
  assert.equal(PUBLIC_SITE_ORIGIN, 'https://shansusdzar.com');
  assert.equal(ADMIN_SITE_ORIGIN, 'https://admin.shansusdzar.com');
  assert.equal(DEFAULT_SITE_ORIGIN, 'https://shansusdzar.com');
  assert.equal(normalizeSiteOrigin(''), 'https://shansusdzar.com');
  assert.equal(normalizeSiteOrigin(undefined), 'https://shansusdzar.com');
  assert.equal(normalizeSiteOrigin('https://shansusdzar.com/tentang'), 'https://shansusdzar.com');
  assert.equal(normalizeSiteOrigin('shansusdzar.com'), 'https://shansusdzar.com');
  assert.equal(normalizeSiteOrigin('admin.shansusdzar.com/'), 'https://admin.shansusdzar.com');
  assert.equal(normalizeSiteOrigin('not a url :::'), 'https://shansusdzar.com');
});

test('getRuntimeSiteOrigin and domain href helpers route cleanly between shansusdzar.com and admin.shansusdzar.com', () => {
  assert.equal(getRuntimeSiteOrigin(), 'https://shansusdzar.com');
  assert.equal(isPublicCustomDomainHost('shansusdzar.com'), true);
  assert.equal(isPublicCustomDomainHost('www.shansusdzar.com'), true);
  assert.equal(isAdminSubdomainHost('admin.shansusdzar.com'), true);
  assert.equal(isAdminSubdomainHost('shansusdzar.com'), false);

  assert.equal(resolveAdminPanelHref('/admin', 'shansusdzar.com'), 'https://admin.shansusdzar.com/');
  assert.equal(
    resolveAdminPanelHref('/admin/login', 'shansusdzar.com'),
    'https://admin.shansusdzar.com/login'
  );
  assert.equal(
    resolveAdminPanelHref('/admin/proyek', 'shansusdzar.com'),
    'https://admin.shansusdzar.com/admin/proyek'
  );
  assert.equal(resolveAdminPanelHref('/admin/login', 'localhost'), '/admin/login');

  assert.equal(resolvePublicHomeHref('/', 'admin.shansusdzar.com'), 'https://shansusdzar.com/');
  assert.equal(
    resolvePublicHomeHref('/produk', 'admin.shansusdzar.com'),
    'https://shansusdzar.com/produk'
  );
  assert.equal(resolvePublicHomeHref('/', 'localhost'), '/');
});

