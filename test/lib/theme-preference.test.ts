import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_THEME,
  parseThemeModeParam,
  resolveInitialTheme,
  resolveThemeMetaConfig,
  resolveThemeUrlDirective,
  shouldTriggerDeployReload,
} from '../../src/lib/theme-preference';

test('resolveInitialTheme defaults to light when storage is empty or unrecognised', () => {
  assert.equal(DEFAULT_THEME, 'light');
  assert.equal(resolveInitialTheme(null), 'light');
  assert.equal(resolveInitialTheme(undefined), 'light');
  assert.equal(resolveInitialTheme(''), 'light');
  assert.equal(resolveInitialTheme('system'), 'light');
  assert.equal(resolveInitialTheme('light'), 'light');
});

test('resolveInitialTheme honours explicit dark mode selection', () => {
  assert.equal(resolveInitialTheme('dark'), 'dark');
});

test('parseThemeModeParam only accepts light or dark (case-insensitive)', () => {
  assert.equal(parseThemeModeParam('light'), 'light');
  assert.equal(parseThemeModeParam('dark'), 'dark');
  assert.equal(parseThemeModeParam('  LIGHT  '), 'light');
  assert.equal(parseThemeModeParam('Dark'), 'dark');
  assert.equal(parseThemeModeParam('custom'), null);
  assert.equal(parseThemeModeParam(''), null);
  assert.equal(parseThemeModeParam(null), null);
});

test('resolveThemeUrlDirective handles /set?mode=... and cleans parameter redirects', () => {
  assert.deepEqual(
    resolveThemeUrlDirective({ pathname: '/set', search: '?mode=light' }),
    { mode: 'light', redirectTo: '/' }
  );
  assert.deepEqual(
    resolveThemeUrlDirective({ pathname: '/set', search: '?mode=dark' }),
    { mode: 'dark', redirectTo: '/' }
  );
  assert.deepEqual(
    resolveThemeUrlDirective({ pathname: '/set/', search: '?mode=DARK' }),
    { mode: 'dark', redirectTo: '/' }
  );
  assert.deepEqual(
    resolveThemeUrlDirective({ pathname: '/set', search: '' }),
    { mode: null, redirectTo: '/' }
  );
  assert.deepEqual(
    resolveThemeUrlDirective({ pathname: '/set', search: '?mode=invalid' }),
    { mode: null, redirectTo: '/' }
  );
  assert.deepEqual(
    resolveThemeUrlDirective({ pathname: '/set', search: '?mode=dark&to=/produk' }),
    { mode: 'dark', redirectTo: '/produk' }
  );
  assert.deepEqual(
    resolveThemeUrlDirective({ pathname: '/set', search: '?mode=dark&to=https://evil.example' }),
    { mode: 'dark', redirectTo: '/' }
  );
  assert.deepEqual(
    resolveThemeUrlDirective({ pathname: '/set', search: '?mode=dark&to=//evil.example' }),
    { mode: 'dark', redirectTo: '/' }
  );
  assert.deepEqual(
    resolveThemeUrlDirective({ pathname: '/produk', search: '?mode=dark' }),
    { mode: 'dark', redirectTo: '/produk' }
  );
  assert.deepEqual(
    resolveThemeUrlDirective({ pathname: '/produk', search: '?mode=light&kategori=dapur' }),
    { mode: 'light', redirectTo: '/produk?kategori=dapur' }
  );
  assert.deepEqual(
    resolveThemeUrlDirective({ pathname: '/produk', search: '?mode=custom' }),
    { mode: null, redirectTo: null }
  );
  assert.deepEqual(
    resolveThemeUrlDirective({ pathname: '/pengaturan', search: '' }),
    { mode: null, redirectTo: null }
  );
});

test('resolveThemeMetaConfig maps theme modes to native OS bar colors', () => {
  assert.deepEqual(resolveThemeMetaConfig('dark'), {
    colorScheme: 'dark',
    themeColor: '#171716',
    appleStatusBarStyle: 'black',
  });
  assert.deepEqual(resolveThemeMetaConfig('light'), {
    colorScheme: 'light',
    themeColor: '#fafafa',
    appleStatusBarStyle: 'default',
  });
});

test('shouldTriggerDeployReload only reloads returning controlled clients outside cooldown', () => {
  assert.equal(
    shouldTriggerDeployReload({
      hadController: false,
      isReloading: false,
      lastReloadAt: null,
      now: 100_000,
    }),
    false
  );

  assert.equal(
    shouldTriggerDeployReload({
      hadController: true,
      isReloading: true,
      lastReloadAt: null,
      now: 100_000,
    }),
    false
  );

  assert.equal(
    shouldTriggerDeployReload({
      hadController: true,
      isReloading: false,
      lastReloadAt: 95_000,
      now: 100_000,
    }),
    false
  );

  assert.equal(
    shouldTriggerDeployReload({
      hadController: true,
      isReloading: false,
      lastReloadAt: 85_000,
      now: 100_000,
    }),
    true
  );

  assert.equal(
    shouldTriggerDeployReload({
      hadController: true,
      isReloading: false,
      lastReloadAt: null,
      now: 100_000,
    }),
    true
  );
});
