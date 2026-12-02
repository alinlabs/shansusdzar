import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_SITE_ORIGIN,
  DEFAULT_SITE_ORIGIN,
  LOGIN_SITE_ORIGIN,
  PUBLIC_SITE_ORIGIN,
  getRuntimeSiteOrigin,
  isAdminSubdomainHost,
  isLoginSubdomainHost,
  isPublicCustomDomainHost,
  normalizeSiteOrigin,
  resolveAdminLoginHref,
  resolveAdminPanelHref,
  resolveAdminPostLoginHref,
  resolvePublicHomeHref,
  resolveSubdomainRouteRedirect,
} from '../../src/lib/site-url';

test('normalizeSiteOrigin normalizes domains cleanly and defaults to shansusdzar.com', () => {
  assert.equal(PUBLIC_SITE_ORIGIN, 'https://shansusdzar.com');
  assert.equal(ADMIN_SITE_ORIGIN, 'https://admin.shansusdzar.com');
  assert.equal(LOGIN_SITE_ORIGIN, 'https://login.shansusdzar.com');
  assert.equal(DEFAULT_SITE_ORIGIN, 'https://shansusdzar.com');
  assert.equal(normalizeSiteOrigin(''), 'https://shansusdzar.com');
  assert.equal(normalizeSiteOrigin(undefined), 'https://shansusdzar.com');
  assert.equal(normalizeSiteOrigin('https://shansusdzar.com/tentang'), 'https://shansusdzar.com');
  assert.equal(normalizeSiteOrigin('shansusdzar.com'), 'https://shansusdzar.com');
  assert.equal(normalizeSiteOrigin('admin.shansusdzar.com/'), 'https://admin.shansusdzar.com');
  assert.equal(normalizeSiteOrigin('login.shansusdzar.com/'), 'https://login.shansusdzar.com');
  assert.equal(normalizeSiteOrigin('not a url :::'), 'https://shansusdzar.com');
});

test('getRuntimeSiteOrigin and domain href helpers route cleanly between shansusdzar.com, login.shansusdzar.com, and admin.shansusdzar.com', () => {
  assert.equal(getRuntimeSiteOrigin(), 'https://shansusdzar.com');
  assert.equal(isPublicCustomDomainHost('shansusdzar.com'), true);
  assert.equal(isPublicCustomDomainHost('www.shansusdzar.com'), true);
  assert.equal(isAdminSubdomainHost('admin.shansusdzar.com'), true);
  assert.equal(isAdminSubdomainHost('shansusdzar.com'), false);
  assert.equal(isLoginSubdomainHost('login.shansusdzar.com'), true);
  assert.equal(isLoginSubdomainHost('admin.shansusdzar.com'), false);

  assert.equal(resolveAdminPanelHref('/admin', 'shansusdzar.com'), 'https://admin.shansusdzar.com/');
  assert.equal(
    resolveAdminPanelHref('/admin/login', 'shansusdzar.com'),
    'https://login.shansusdzar.com/'
  );
  assert.equal(
    resolveAdminPanelHref('/admin/login', 'admin.shansusdzar.com'),
    'https://login.shansusdzar.com/'
  );
  assert.equal(
    resolveAdminPanelHref('/admin/proyek', 'shansusdzar.com'),
    'https://admin.shansusdzar.com/admin/proyek'
  );
  assert.equal(resolveAdminPanelHref('/admin/login', 'localhost'), '/admin/login');

  assert.equal(resolveAdminLoginHref('shansusdzar.com'), 'https://login.shansusdzar.com/');
  assert.equal(resolveAdminLoginHref('admin.shansusdzar.com'), 'https://login.shansusdzar.com/');
  assert.equal(resolveAdminLoginHref('login.shansusdzar.com'), '/');
  assert.equal(resolveAdminLoginHref('localhost'), '/admin/login');

  assert.equal(resolveAdminPostLoginHref('/admin', 'login.shansusdzar.com'), 'https://admin.shansusdzar.com/');
  assert.equal(
    resolveAdminPostLoginHref('/admin/proyek', 'login.shansusdzar.com'),
    'https://admin.shansusdzar.com/admin/proyek'
  );
  assert.equal(resolveAdminPostLoginHref('/admin', 'localhost'), '/admin');

  assert.equal(resolvePublicHomeHref('/', 'admin.shansusdzar.com'), 'https://shansusdzar.com/');
  assert.equal(resolvePublicHomeHref('/', 'login.shansusdzar.com'), 'https://shansusdzar.com/');
  assert.equal(
    resolvePublicHomeHref('/produk', 'admin.shansusdzar.com'),
    'https://shansusdzar.com/produk'
  );
  assert.equal(resolvePublicHomeHref('/', 'localhost'), '/');
});

test('resolveSubdomainRouteRedirect isolates login, admin, and public routes per subdomain in production and preserves dev single-host routes', () => {
  // Production public domain redirects admin & login paths to their respective subdomains
  assert.equal(
    resolveSubdomainRouteRedirect('/admin', '', '', 'shansusdzar.com'),
    'https://admin.shansusdzar.com/'
  );
  assert.equal(
    resolveSubdomainRouteRedirect('/admin/proyek', '?tab=aktif', '', 'www.shansusdzar.com'),
    'https://admin.shansusdzar.com/admin/proyek?tab=aktif'
  );
  assert.equal(
    resolveSubdomainRouteRedirect('/admin/login', '', '', 'shansusdzar.com'),
    'https://login.shansusdzar.com/'
  );
  assert.equal(
    resolveSubdomainRouteRedirect('/auth', '?token=xyz', '', 'shansusdzar.com'),
    'https://login.shansusdzar.com/auth?token=xyz'
  );
  assert.equal(resolveSubdomainRouteRedirect('/produk', '', '', 'shansusdzar.com'), null);

  // Production login subdomain redirects /admin/* (other than /admin/login or /admin/auth) to admin subdomain
  assert.equal(resolveSubdomainRouteRedirect('/', '', '', 'login.shansusdzar.com'), null);
  assert.equal(resolveSubdomainRouteRedirect('/auth', '?token=abc', '', 'login.shansusdzar.com'), null);
  assert.equal(
    resolveSubdomainRouteRedirect('/admin/proyek', '', '', 'login.shansusdzar.com'),
    'https://admin.shansusdzar.com/admin/proyek'
  );

  // Production admin subdomain redirects login & auth paths to login subdomain
  assert.equal(
    resolveSubdomainRouteRedirect('/admin/login', '?next=%2Fadmin%2Fproyek', '', 'admin.shansusdzar.com'),
    'https://login.shansusdzar.com/?next=%2Fadmin%2Fproyek'
  );
  assert.equal(
    resolveSubdomainRouteRedirect('/auth', '?token=abc', '', 'admin.shansusdzar.com'),
    'https://login.shansusdzar.com/auth?token=abc'
  );
  assert.equal(resolveSubdomainRouteRedirect('/admin/proyek', '', '', 'admin.shansusdzar.com'), null);

  // Development & preview hosts keep all routes on a single host
  for (const devHost of [
    'localhost',
    '127.0.0.1',
    'ais-dev-abc.asia-southeast1.run.app',
    'preview-123.shansusdzar.pages.dev',
  ]) {
    assert.equal(resolveSubdomainRouteRedirect('/admin', '', '', devHost), null);
    assert.equal(resolveSubdomainRouteRedirect('/admin/login', '', '', devHost), null);
    assert.equal(resolveSubdomainRouteRedirect('/auth', '?token=abc', '', devHost), null);
  }
});

