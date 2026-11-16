const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../xxgg-local-mode.js'), 'utf8');

function boot(initial = {}, config = {}) {
  const data = new Map(Object.entries(initial));
  const listeners = {};
  let observer, loginClicks = 0;
  function element() {
    return { style: {}, children: [], setAttribute() {},
      addEventListener(name, fn) { this[name] = fn; },
      appendChild(child) { this.children.push(child); child.parentNode = this; },
      removeChild(child) { this.children = this.children.filter(c => c !== child); child.parentNode = null; } };
  }
  const document = { readyState: 'complete', body: element(), createElement: element,
    querySelector: () => ({ click() { loginClicks++; } }) };
  const fetch = async () => new Response('{}');
  const window = { document, fetch, Response, __XXGG_WEB_CONFIG__: config,
    location: { href: 'https://example.test/xxgg-ielts-web/#/' },
    localStorage: { getItem: k => data.get(k) || null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) },
    addEventListener: (name, fn) => { listeners[name] = fn; },
    MutationObserver: class { constructor(fn) { observer = fn; } observe() {} } };
  vm.runInNewContext(source, { window, URL, URLSearchParams, console });
  return { window, document, data, listeners, fetch, render: () => observer(), clicks: () => loginClicks };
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
