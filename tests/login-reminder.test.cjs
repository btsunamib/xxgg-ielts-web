const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../xxgg-local-mode.js'), 'utf8');

function boot(initial = {}, config = {}) {
  const data = new Map(Object.entries(initial));
  const listeners = {};
  let observer, loginClicks = 0;
  const ui = { hint: false, login: true, auth: false, settings: true, menu: false,
    hintClicks: 0, settingsClicks: 0 };
  function element() {
    return { style: {}, children: [], setAttribute() {},
      addEventListener(name, fn) { this[name] = fn; },
      appendChild(child) { this.children.push(child); child.parentNode = this; },
      removeChild(child) { this.children = this.children.filter(c => c !== child); child.parentNode = null; } };
  }
  const login = { textContent: ' 登录 / 注册 ', click() { loginClicks++; ui.auth = true; ui.menu = false; } };
  const hint = { textContent: '点击揭秘', click() { ui.hintClicks++; } };
  const settings = {
    getAttribute: key => key === 'aria-expanded' ? String(ui.menu) : null,
    click() { ui.settingsClicks++; queueMicrotask(() => { ui.menu = !ui.menu; }); }
  };
  const document = { readyState: 'complete', body: element(), createElement: element,
    querySelector(selector) {
      if (selector === '.ielts-auth') return ui.auth ? {} : null;
      if (selector === '.ielts-rail-settings > button[aria-haspopup="menu"]') return ui.settings ? settings : null;
      // Catalogue hint and login have identical button classes. The hint is first in DOM order.
      if (selector === '.ielts-login-banner-btn' && ui.hint) return hint;
      if (selector === '.ielts-login-banner-btn' ||
          selector === '.ielts-login-banner[aria-label="登录提示"] > button.ielts-login-banner-btn') {
        return ui.login ? login : null;
      }
      return null;
    },
    querySelectorAll(selector) {
      if (!ui.menu || !selector.includes('.ielts-sb-acct-pop-item')) return [];
      return [{ textContent: '登录 / 注册说明', click: hint.click }, login];
    }
  };
  const fetch = async () => new Response('{}');
  const window = { document, fetch, Response, __XXGG_WEB_CONFIG__: config,
    location: { href: 'https://example.test/xxgg-ielts-web/#/?albumId=reading' },
    localStorage: { getItem: k => data.get(k) || null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) },
    addEventListener: (name, fn) => { listeners[name] = fn; },
    MutationObserver: class { constructor(fn) { observer = fn; } observe() {} } };
  vm.runInNewContext(source, { window, URL, URLSearchParams, console });
  return { window, document, data, listeners, fetch, ui, render: () => observer(), clicks: () => loginClicks };
}

test('new visitors stay logged out, use the real API and can open the login dialog', () => {
  const h = boot();
  assert.equal(h.data.has('token'), false);
  assert.equal(h.window.fetch, h.fetch);
  assert.equal(h.window.__xxggLocalMode.reason, 'login-required');
  const notice = h.document.body.children[0];
  assert.match(notice.children[0].textContent, /答案可能不准确，且没有解析/);
  notice.children[1].click();
  assert.equal(h.clicks(), 1);
});

test('the reminder targets the login prompt even when an outbound library hint comes first', () => {
  const h = boot();
  h.ui.hint = true;
  const url = h.window.location.href;
  h.document.body.children[0].children[1].click();
  assert.equal(h.ui.hintClicks, 0);
  assert.equal(h.clicks(), 1);
  assert.equal(h.ui.settingsClicks, 0);
  assert.equal(h.window.location.href, url);
});

test('a page without a login prompt uses the settings menu and keeps the current page', async () => {
  for (const menu of [false, true]) {
    const h = boot();
    Object.assign(h.ui, { login: false, menu });
    const url = h.window.location.href;
    h.document.body.children[0].children[1].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.clicks(), 1);
    assert.equal(h.ui.hintClicks, 0);
    assert.equal(h.ui.settingsClicks, menu ? 0 : 1);
    assert.equal(h.window.location.href, url);
  }
});

test('the login form hides the reminder until the visitor returns to the catalogue', () => {
  const h = boot();
  h.document.body.children[0].children[1].click();
  h.render();
  assert.equal(h.document.body.children.length, 0);
  h.ui.auth = false;
  h.render();
  assert.equal(h.document.body.children.length, 1);
});

test('without a mounted login entry the reminder never navigates away or follows a hint', () => {
  const h = boot();
  const button = h.document.body.children[0].children[1];
  const url = h.window.location.href;
  Object.assign(h.ui, { login: false, settings: false, hint: true });
  h.render();
  assert.equal(button.hidden, true);
  button.click();
  assert.equal(h.ui.hintClicks, 0);
  assert.equal(h.window.location.href, url);
  h.ui.settings = true;
  h.render();
  assert.equal(button.hidden, false);
});

test('legacy local sessions are removed while stored practice data survives', () => {
  const h = boot({ token: 'local-device', user: '{"id":"local-device"}', 'xxgg.local.v1': 'saved-practice', other: 'keep' });
  assert.equal(h.data.has('token'), false);
  assert.equal(h.data.has('user'), false);
  assert.equal(h.data.get('xxgg.local.v1'), 'saved-practice');
  assert.equal(h.data.get('other'), 'keep');
  assert.equal(h.document.body.children.length, 1);
});

test('real sessions remain intact; reminder follows same-tab login and cross-tab logout', () => {
  const h = boot({ token: 'real-account', user: 'real-user' });
  assert.equal(h.data.get('token'), 'real-account');
  assert.equal(h.data.get('user'), 'real-user');
  assert.equal(h.window.fetch, h.fetch);
  assert.equal(h.document.body.children.length, 0);
  h.data.delete('token'); h.listeners.storage();
  assert.equal(h.document.body.children.length, 1);
  h.data.set('token', 'another-real-account'); h.render();
  assert.equal(h.document.body.children.length, 0);
  h.data.delete('token'); h.render();
  assert.equal(h.document.body.children.length, 1);
});

test('disabling local mode still migrates old device sessions and warns visitors', () => {
  const h = boot({ token: 'local-device' }, { localMode: false });
  assert.equal(h.data.has('token'), false);
  assert.equal(h.document.body.children.length, 1);
});
