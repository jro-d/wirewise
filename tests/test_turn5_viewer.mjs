import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { LAB_LESSONS } from '../src/data/labTemplates.ts';
import { embeddedProjectText, isEmbeddedViewOnly, readEmbeddedProject } from '../src/utils/embeddedProject.ts';
import { PROJECT_FILE_ACCEPT, ProjectFileError, parseProjectFile } from '../src/utils/projectFile.ts';
import { SHARED_CACHE, SHARED_KEY, SHARED_PARAM, isSharedLaunch } from '../src/utils/sharedFile.ts';
import { getBreakpoint, SHORT_TOUCH_QUERY } from '../src/hooks/useBreakpoint.ts';

console.log('--- View-only HTML ---');
{
  const doc = (attribute) => ({
    getElementById: (id) => (id === 'wirewise-embedded-project' ? { textContent: '{"devices":[]}', getAttribute: () => attribute } : null),
  });
  assert.equal(isEmbeddedViewOnly(doc('true')), true);
  assert.equal(isEmbeddedViewOnly(doc(null)), false, 'pages saved by earlier releases stay editable');
  assert.equal(isEmbeddedViewOnly({ getElementById: () => null }), false);
  assert.ok(readEmbeddedProject(doc('true')));
  assert.match(fs.readFileSync('src/App.tsx', 'utf8'), /setAttribute\(VIEW_ONLY_ATTRIBUTE, 'true'\)/, 'the export marks its copy view-only');

  // A saved page opens like a project file, for phones that will not run a local page
  const project = LAB_LESSONS[0].project;
  const json = JSON.stringify(project).replace(/</g, '\\u003c');
  const page = (id) => `<!doctype html>\n<html><head><script id="${id}" type="application/json" data-view-only="true">${json}</script></head>`
    + `<body><script>const marker = "#wirewise-embedded-project";</script></body></html>`;
  for (const id of ['wirewise-embedded-project', 'voltlab-embedded-project']) {
    const opened = parseProjectFile(page(id));
    assert.equal(opened.devices.length, project.devices.length, `${id}: devices read from the page`);
    assert.equal(opened.wires.length, project.wires.length);
  }
  assert.equal(embeddedProjectText('<html><script>const a = 1;</script></html>'), null);
  assert.throws(() => parseProjectFile('<!doctype html><title>Something else</title>'), ProjectFileError);
  assert.ok(PROJECT_FILE_ACCEPT.split(',').includes('.html'));
  console.log('✓ marked view-only, older pages unchanged, and the page opens as a project');
}

console.log('\n--- Phones, either way up ---');
{
  const at = (matching) => {
    globalThis.window = { matchMedia: (q) => ({ matches: matching.includes(q) }) };
    return getBreakpoint();
  };
  const wide = '(min-width: 768px)';
  const desktop = '(min-width: 1280px)';
  assert.equal(at([]), 'phone');
  assert.equal(at([wide]), 'tablet');
  assert.equal(at([wide, desktop]), 'desktop');
  assert.equal(at([wide, SHORT_TOUCH_QUERY]), 'phone', 'a phone held sideways');
  delete globalThis.window;
  assert.ok(fs.readFileSync('site/index.html', 'utf8').includes(SHORT_TOUCH_QUERY), 'the download page uses the same rule');
  console.log('✓ narrow screens and short touch screens are phones');
}

console.log('\n--- Install, offline and sharing ---');
{
  const manifest = JSON.parse(fs.readFileSync('public/manifest.webmanifest', 'utf8'));
  for (const icon of manifest.icons.filter((i) => i.type === 'image/png')) {
    const png = fs.readFileSync(`public/${icon.src}`);
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes, icon.src);
  }
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable' && i.type === 'image/png'));
  assert.equal(manifest.share_target.method, 'POST');
  assert.ok(manifest.share_target.params.files[0].accept.includes('.wirewise'));
  assert.match(fs.readFileSync('index.html', 'utf8'), /rel="apple-touch-icon"/);
  assert.equal(isSharedLaunch(`?${SHARED_PARAM}=1`), true);
  assert.equal(isSharedLaunch(''), false);

  // Run the service worker against a small stand-in for the browser
  const base = 'https://example.test/app/';
  const key = (r) => new URL(typeof r === 'string' ? r : r.url, base).href;
  const stores = new Map();
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      addAll: async (list) => { for (const url of list) store.set(key(url), await fetchStub(url)); },
      put: async (url, res) => void store.set(key(url), res),
      match: async (url) => store.get(key(url))?.clone(),
    };
  };
  const html = '<script type="module" crossorigin src="./assets/index-abc.js"></script><link rel="stylesheet" href="./assets/index-def.css">';
  const fetchStub = async (url) => new Response(key(url).endsWith('index.html') ? html : 'file');
  const handlers = {};
  const context = vm.createContext({
    self: { location: new URL(base), addEventListener: (type, fn) => (handlers[type] = fn), skipWaiting: async () => {}, clients: { claim: async () => {} } },
    caches: { open, keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n), match: async () => undefined },
    fetch: fetchStub,
    URL,
    Response: class extends Response {
      static redirect(url, status) { return new Response(null, { status, headers: { location: url } }); }
    },
  });
  vm.runInContext(fs.readFileSync('public/sw.js', 'utf8'), context);
  const run = async (type, event = {}) => {
    let work;
    handlers[type]({ ...event, waitUntil: (p) => (work = p), respondWith: (p) => (work = p) });
    return work;
  };

  await run('install');
  const shell = [...stores.entries()].find(([n]) => n.startsWith('wirewise-shell'))[1];
  for (const file of ['assets/index-abc.js', 'assets/index-def.css', 'index.html', 'manifest.webmanifest']) {
    assert.ok(shell.has(base + file), `cached on the first visit: ${file}`);
  }

  const form = new FormData();
  form.append('file', new File(['{"devices":[],"wires":[]}'], 'my circuit.wirewise'));
  const reply = await run('fetch', { request: { method: 'POST', url: `${base}share-target`, formData: async () => form } });
  assert.equal(reply.status, 303);
  assert.equal(reply.headers.get('location'), `./?${SHARED_PARAM}=1`);
  const waiting = stores.get(SHARED_CACHE).get(key(SHARED_KEY));
  assert.equal(decodeURIComponent(waiting.headers.get('x-file-name')), 'my circuit.wirewise');
  assert.match(await waiting.text(), /"devices"/);

  stores.set('wirewise-shell-old', new Map());
  await run('activate');
  assert.ok(!stores.has('wirewise-shell-old'), 'the previous release is dropped');
  assert.ok(stores.has(SHARED_CACHE), 'a shared file waiting to be opened survives an update');
  console.log('✓ icons, app files cached on the first visit, and a shared file handed to the app');
}

console.log('\nTURN 5 VIEWER TESTS PASSED');
