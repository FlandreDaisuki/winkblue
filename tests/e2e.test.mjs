import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import puppeteer from 'puppeteer';

/**
 * @typedef {object} BrowserState
 * @property {typeof import('../src/index.js').Winkblue} Winkblue
 * @property {import('../src/index.js').Winkblue} winkblue
 * @property {string[]} calls
 * @property {(selector: string, label: string, instance?: import('../src/index.js').Winkblue) => void} watch
 * @property {() => Promise<void>} nextTask
 * @property {number} largeCount
 * @property {number} largeCompletedAt
 * @property {WeakRef<Element>[]} memoryRefs
 * @property {number} memoryCalls
 * @property {import('../src/index.js').Winkblue} memoryInstance
 */

/** @type {import('puppeteer').Browser} */
let browser;
/** @type {import('node:http').Server} */
let server;
/** @type {import('puppeteer').Page} */
let page;
/** @type {string} */
let baseURL;
/** @type {string[]} */
let pageErrors;

before(async () => {
  const source = await readFile(new URL('../src/index.js', import.meta.url));
  server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (request.url === '/winkblue.mjs') {
      response.writeHead(200, { 'Content-Type': 'text/javascript' });
      response.end(source);
    }
    else if (request.url === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.end('<!doctype html><html><head><title>Winkblue E2E</title></head><body></body></html>');
    }
    else {
      response.writeHead(404);
      response.end();
    }
  });
  /** @type {Promise<void>} */
  const listening = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  await listening;
  const address = server.address();
  assert(address && typeof address !== 'string');
  baseURL = 'http://127.0.0.1:' + address.port;
  browser = await puppeteer.launch({ args: ['--no-sandbox'] });
  console.log('Browser: ' + await browser.version());
});

after(async () => {
  await browser?.close();
  if (server) {
    /** @type {Promise<void>} */
    const closed = new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
    await closed;
  }
});

beforeEach(async () => {
  page = await browser.newPage();
  page.setDefaultTimeout(15000);
  pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error instanceof Error ? error.message : String(error)));
  await page.goto(baseURL);
  await page.evaluate(async () => {
    const modulePath = '/winkblue.mjs';
    /** @type {typeof import('../src/index.js')} */
    const { Winkblue, winkblue } = await import(modulePath);
    Object.assign(window, { Winkblue, winkblue, calls: [] });
    window.watch = (selector, label, instance = winkblue) => {
      instance.on(selector, element => window.calls.push(label + ':' + element.id));
    };
    window.nextTask = async () => {
      // Let the observer queue its timers before this timer is queued.
      await Promise.resolve();
      await new Promise(resolve => setTimeout(resolve, 0));
    };
  });
  assert.match(await page.evaluate(() => String(MutationObserver)), /\[native code\]/);
});

afterEach(async () => {
  await page?.close();
  assert.deepEqual(pageErrors, []);
});

test('finds added subtrees, including hidden elements', async () => {
  const calls = await page.evaluate(async () => {
    window.watch('.target', 'found');
    const root = document.createElement('div');
    root.innerHTML = '<span id="visible" class="target"></span>'
      + '<span id="hidden" class="target" hidden></span>'
      + '<div style="display:none"><span id="nested" class="target"></span></div>';
    document.body.append(root);
    await window.nextTask();
    return window.calls;
  });
  assert.deepEqual(calls, ['found:visible', 'found:hidden', 'found:nested']);
});

test('finds an element after its attributes match', async () => {
  const calls = await page.evaluate(async () => {
    const element = document.createElement('div');
    element.id = 'changed';
    document.body.append(element);
    window.watch('[data-ready="yes"]', 'found');
    element.setAttribute('data-ready', 'yes');
    await window.nextTask();
    return window.calls;
  });
  assert.deepEqual(calls, ['found:changed']);
});

test('keeps callback execution asynchronous', async () => {
  const result = await page.evaluate(async () => {
    let phase = 'append';
    /** @type {string[]} */
    const phases = [];
    window.winkblue.on('.target', () => phases.push(phase));
    document.body.insertAdjacentHTML('beforeend', '<div class="target"></div>');
    const afterAppend = phases.length;
    await Promise.resolve();
    const afterObserver = phases.length;
    phase = 'timer';
    await window.nextTask();
    return { afterAppend, afterObserver, phases };
  });
  assert.deepEqual(result, { afterAppend: 0, afterObserver: 0, phases: ['timer'] });
});

test('deduplicates a reinserted element', async () => {
  const calls = await page.evaluate(async () => {
    window.watch('.target', 'found');
    const element = document.createElement('div');
    element.id = 'reused';
    element.className = 'target';
    document.body.append(element);
    await window.nextTask();
    element.remove();
    await window.nextTask();
    document.body.append(element);
    await window.nextTask();
    return window.calls;
  });
  assert.deepEqual(calls, ['found:reused']);
});

test('deduplicates an element when its attributes match again', async () => {
  const calls = await page.evaluate(async () => {
    window.watch('.target', 'found');
    document.body.innerHTML = '<div id="changed" class="target"></div>';
    await window.nextTask();
    const element = document.getElementById('changed');
    if (!element) { throw new Error('Missing #changed.'); }
    element.classList.remove('target');
    await window.nextTask();
    element.classList.add('target');
    await window.nextTask();
    return window.calls;
  });
  assert.deepEqual(calls, ['found:changed']);
});

test('deduplicates removal and insertion in the same mutation batch', async () => {
  const calls = await page.evaluate(async () => {
    window.watch('.target', 'found');
    document.body.innerHTML = '<div id="reused" class="target"></div>';
    await window.nextTask();
    const element = document.getElementById('reused');
    if (!element) { throw new Error('Missing #reused.'); }
    element.remove();
    document.body.append(element);
    await window.nextTask();
    return window.calls;
  });
  assert.deepEqual(calls, ['found:reused']);
});

test('runs each callback for overlapping selectors', async () => {
  const calls = await page.evaluate(async () => {
    window.watch('.target', 'first');
    window.watch('.target', 'second');
    window.watch('[data-ready]', 'third');
    document.body.innerHTML = '<div id="one" class="target" data-ready></div>';
    await window.nextTask();
    return window.calls;
  });
  assert.deepEqual(calls, ['first:one', 'second:one', 'third:one']);
});

for (const count of [1, 8]) {
  test(`scans once per batch for the same selector (subscriptions: ${count})`, async () => {
    const result = await page.evaluate(async (count) => {
      const hits = '<span class="hit"></span>'.repeat(10000);
      document.body.innerHTML = `<div hidden>${hits}</div>`;
      let queries = 0;
      document.querySelectorAll = new Proxy(document.querySelectorAll, {
        apply(target, receiver, args) {
          if (args[0] === '.hit') { queries++; }
          return Reflect.apply(target, receiver, args);
        },
      });

      let calls = 0;
      /** @type {Promise<void>} */
      const done = new Promise((resolve) => {
        for (let i = 0; i < count; i++) {
          window.winkblue.on('.hit', () => {
            if (++calls === count * 10000) { resolve(); }
          });
        }
      });
      document.body.dataset.tick = 'start';
      await done;
      const firstScan = queries;
      queries = 0;
      for (let i = 0; i < 50; i++) {
        document.body.dataset.tick = String(i);
        await Promise.resolve();
      }
      await window.nextTask();
      window.winkblue.off('.hit');
      document.body.dataset.tick = 'stopped';
      await window.nextTask();
      return { firstScan, queries, calls };
    }, count);
    assert.deepEqual(result, { firstScan: 1, queries: 50, calls: count * 10000 });
  });
}

test('gives a late subscription its own element history', async () => {
  const calls = await page.evaluate(async () => {
    window.watch('.target', 'first');
    document.body.innerHTML = '<div id="one" class="target"></div><div id="two" class="target"></div>';
    await window.nextTask();
    const second = document.getElementById('two');
    if (!second) { throw new Error('Missing #two.'); }
    second.remove();
    await window.nextTask();
    window.watch('.target', 'late');
    document.body.setAttribute('data-change', 'yes');
    await window.nextTask();
    document.body.append(second);
    await window.nextTask();
    return window.calls;
  });
  assert.deepEqual(calls, ['first:one', 'first:two', 'late:one', 'late:two']);
});

test('keeps separate instances independent', async () => {
  const calls = await page.evaluate(async () => {
    const first = window.Winkblue.new();
    const second = new window.Winkblue();
    window.watch('.target', 'first', first);
    window.watch('.target', 'second', second);
    window.watch('.target', 'singleton');
    document.body.innerHTML = '<div id="one" class="target"></div>';
    await window.nextTask();
    first.reset();
    document.body.insertAdjacentHTML('beforeend', '<div id="two" class="target"></div>');
    await window.nextTask();
    return window.calls;
  });
  assert.deepEqual(calls, [
    'first:one', 'second:one', 'singleton:one', 'second:two', 'singleton:two',
  ]);
});

test('finds existing siblings after nth-child membership changes', async () => {
  const calls = await page.evaluate(async () => {
    window.watch('li:nth-child(even)', 'even');
    document.body.innerHTML = '<ul><li id="one"></li><li id="two"></li></ul>';
    await window.nextTask();
    const list = document.querySelector('ul');
    if (!list) { throw new Error('Missing test list.'); }
    list.insertAdjacentHTML('afterbegin', '<li id="new"></li>');
    await window.nextTask();
    return window.calls;
  });
  assert.deepEqual(calls, ['even:two', 'even:one']);
});

test('off removes one callback or all callbacks for a selector', async () => {
  const calls = await page.evaluate(async () => {
    /** @param {Element} element */
    const first = element => window.calls.push('first:' + element.id);
    /** @param {Element} element */
    const second = element => window.calls.push('second:' + element.id);
    window.winkblue.on('.target', first);
    window.winkblue.on('.target', second);
    document.body.innerHTML = '<div id="one" class="target"></div>';
    await Promise.resolve();
    window.winkblue.off('.target', first);
    await window.nextTask();
    document.body.insertAdjacentHTML('beforeend', '<div id="two" class="target"></div>');
    await window.nextTask();
    window.winkblue.off('.target');
    document.body.insertAdjacentHTML('beforeend', '<div id="three" class="target"></div>');
    await window.nextTask();
    window.winkblue.on('.target', first);
    document.body.toggleAttribute('data-restart');
    await window.nextTask();
    return window.calls;
  });
  assert.deepEqual(calls, ['second:one', 'second:two', 'first:one', 'first:two', 'first:three']);
});

test('reset stops all selectors and allows new subscriptions', async () => {
  const calls = await page.evaluate(async () => {
    window.watch('.a', 'a');
    window.watch('.b', 'b');
    document.body.innerHTML = '<div id="one" class="a"></div><div id="two" class="b"></div>';
    await window.nextTask();
    window.winkblue.reset();
    document.body.insertAdjacentHTML('beforeend', '<div class="a b"></div>');
    await window.nextTask();
    document.body.replaceChildren();
    window.watch('.target', 'new');
    document.body.innerHTML = '<div id="three" class="target"></div>';
    await window.nextTask();
    return window.calls;
  });
  assert.deepEqual(calls, ['a:one', 'b:two', 'new:three']);
});

test('keeps 100001 matching elements deduplicated on later mutations', async (t) => {
  const batch = await page.evaluate(async () => {
    window.largeCount = 0;
    window.largeCompletedAt = 0;
    window.winkblue.on('.large', () => {
      window.largeCount++;
      if (window.largeCount === 100001) { window.largeCompletedAt = performance.now(); }
    });
    const root = document.createElement('div');
    root.id = 'large-root';
    root.hidden = true;
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < 100001; i++) {
      const element = document.createElement('span');
      element.className = 'large';
      fragment.append(element);
    }
    root.append(fragment);
    const started = performance.now();
    document.body.append(root);
    await Promise.resolve();
    return { started, peakPending: 100001 - window.largeCount };
  });
  await page.waitForFunction(() => window.largeCount === 100001);
  const duration = await page.evaluate((started) => window.largeCompletedAt - started, batch.started);
  t.diagnostic(`Peak pending callbacks: ${batch.peakPending}; callback completion time: ${duration.toFixed(1)} ms`);
  const count = await page.evaluate(async () => {
    const element = document.querySelector('#large-root > .large');
    if (!element) { throw new Error('Missing large test element.'); }
    element.setAttribute('data-change', 'yes');
    await window.nextTask();
    return window.largeCount;
  });
  assert.equal(count, 100001);
});

async function createMemoryProbe() {
  await page.evaluate(() => {
    window.memoryRefs = [];
    window.memoryCalls = 0;
    if (!window.memoryInstance) {
      window.memoryInstance = new window.Winkblue();
      window.memoryInstance.on('.memory-node', () => { window.memoryCalls++; });
    }
    const root = document.createElement('div');
    root.id = 'memory-root';
    for (let i = 0; i < 256; i++) {
      const element = document.createElement('span');
      element.className = 'memory-node';
      window.memoryRefs.push(new WeakRef(element));
      root.append(element);
    }
    document.body.append(root);
  });
  await page.waitForFunction(() => window.memoryCalls === 256);
  await page.evaluate(async () => {
    const root = document.getElementById('memory-root');
    if (!root) { throw new Error('Missing #memory-root.'); }
    root.remove();
    await window.nextTask();
  });
}

async function countRetainedElements() {
  const session = await page.createCDPSession();
  try {
    await session.send('HeapProfiler.collectGarbage');
    await session.send('HeapProfiler.collectGarbage');
    return await page.evaluate(() =>
      window.memoryRefs.filter(reference => reference.deref() !== undefined).length);
  }
  finally {
    await session.detach();
  }
}

test('reset releases removed elements after full garbage collection', async (t) => {
  await createMemoryProbe();
  const beforeReset = await countRetainedElements();
  await page.evaluate(() => window.memoryInstance.reset());
  const afterReset = await countRetainedElements();
  t.diagnostic('Retained detached elements: before reset=' + beforeReset + ', after reset=' + afterReset);
  assert.equal(afterReset, 0);
});

test('an active subscription permits collection of removed elements', async (t) => {
  for (let cycle = 1; cycle <= 3; cycle++) {
    await createMemoryProbe();
    const retained = await countRetainedElements();
    t.diagnostic(`Cycle ${cycle}: retained detached elements after full GC: ${retained}`);
    assert.equal(retained, 0);
  }
});

test('callback queue uses one pending timer and keeps callback order', async () => {
  const result = await page.evaluate(async () => {
    /** @type {Window} */
    const browserWindow = window;
    const nativeSetTimeout = browserWindow.setTimeout;
    let pendingTimers = 0;
    let peakTimers = 0;
    browserWindow.setTimeout = (handler, delay, ...args) => {
      pendingTimers++;
      peakTimers = Math.max(peakTimers, pendingTimers);
      return nativeSetTimeout(() => {
        pendingTimers--;
        if (typeof handler !== 'function') { throw new Error('Expected a timer callback.'); }
        handler(...args);
      }, delay);
    };

    const instance = new window.Winkblue();
    /** @type {string[]} */
    const calls = [];
    /** @type {Promise<void>} */
    const done = new Promise((resolve) => {
      instance.on('.queued', (element) => {
        calls.push(element.id);
        if (calls.length === 1000) { resolve(); }
      });
    });
    const root = document.createElement('div');
    for (let i = 0; i < 1000; i++) {
      const element = document.createElement('span');
      element.className = 'queued';
      element.id = String(i);
      root.append(element);
    }
    document.body.append(root);
    await done;
    browserWindow.setTimeout = nativeSetTimeout;
    instance.reset();
    return { calls, peakTimers };
  });
  assert.deepEqual(result.calls, Array.from({ length: 1000 }, (_, index) => String(index)));
  assert.equal(result.peakTimers, 1);
});

test('callback queue keeps order across notifications and yields to another subscription', async () => {
  const calls = await page.evaluate(async () => {
    const instance = new window.Winkblue();
    /** @type {string[]} */
    const calls = [];
    /** @type {Promise<void>} */
    const done = new Promise((resolve) => {
      instance.on('.slow', (element) => {
        calls.push(element.id);
        if (element.id === 'slow-one') {
          document.body.insertAdjacentHTML('beforeend', '<div id="slow-three" class="slow"></div>');
        }
        const deadline = performance.now() + 12;
        while (performance.now() < deadline) { /* Keep this callback busy. */ }
        if (calls.length === 4) { resolve(); }
      });
      instance.on('.fast', () => {
        calls.push('fast');
        if (calls.length === 4) { resolve(); }
      });
    });
    document.body.innerHTML = '<div id="slow-one" class="slow"></div>'
      + '<div id="slow-two" class="slow"></div><div class="fast"></div>';
    await done;
    instance.reset();
    return calls;
  });
  assert.deepEqual(calls, ['slow-one', 'fast', 'slow-two', 'slow-three']);
});

test('callback queue does not await callback promises', async () => {
  const result = await page.evaluate(async () => {
    const instance = new window.Winkblue();
    /** @type {string[]} */
    const calls = [];
    let releaseSlow = () => {};
    let finishFast = () => {};
    /** @type {Promise<void>} */
    const gate = new Promise((resolve) => { releaseSlow = resolve; });
    /** @type {Promise<void>} */
    const fastDone = new Promise((resolve) => { finishFast = resolve; });
    instance.on('.queued', async (element) => {
      calls.push(element.id);
      if (element.id === 'slow') {
        await gate;
        calls.push('slow:done');
      }
      else {
        finishFast();
      }
    });
    document.body.innerHTML = '<div id="slow" class="queued"></div><div id="fast" class="queued"></div>';
    await fastDone;
    const beforeRelease = calls.slice();
    releaseSlow();
    await gate;
    instance.reset();
    return { beforeRelease, calls };
  });
  assert.deepEqual(result, {
    beforeRelease: ['slow', 'fast'],
    calls: ['slow', 'fast', 'slow:done'],
  });
});

test('callback queue reports an error and continues with later callbacks', async () => {
  const calls = await page.evaluate(async () => {
    const instance = new window.Winkblue();
    /** @type {string[]} */
    const calls = [];
    /** @type {Promise<void>} */
    const done = new Promise((resolve) => {
      instance.on('.queued', (element) => {
        calls.push(element.id);
        if (element.id === 'first') { throw new Error('Queue callback failure'); }
        resolve();
      });
    });
    document.body.innerHTML = '<div id="first" class="queued"></div><div id="second" class="queued"></div>';
    await done;
    instance.reset();
    return calls;
  });
  assert.deepEqual(calls, ['first', 'second']);
  assert.equal(pageErrors.length, 1);
  assert.match(pageErrors[0], /Queue callback failure$/);
  pageErrors.length = 0;
});

for (const method of ['off', 'reset']) {
  test(`callback queue stops when ${method} is called inside a callback`, async () => {
    const calls = await page.evaluate(async (method) => {
      const instance = new window.Winkblue();
      /** @type {string[]} */
      const calls = [];
      instance.on('.queued', (element) => {
        calls.push(element.id);
        if (method === 'off') { instance.off('.queued'); }
        else { instance.reset(); }
      });
      document.body.innerHTML = '<div id="first" class="queued"></div><div id="second" class="queued"></div>';
      await window.nextTask();
      return calls;
    }, method);
    assert.deepEqual(calls, ['first']);
  });

  test(`${method} releases pending callback elements after garbage collection`, async (t) => {
    const calls = await page.evaluate(async (method) => {
      window.memoryRefs = [];
      window.memoryCalls = 0;
      window.memoryInstance = new window.Winkblue();
      window.memoryInstance.on('.queued', () => { window.memoryCalls++; });
      const root = document.createElement('div');
      for (let i = 0; i < 256; i++) {
        const element = document.createElement('span');
        element.className = 'queued';
        window.memoryRefs.push(new WeakRef(element));
        root.append(element);
      }
      document.body.append(root);
      await Promise.resolve();
      root.remove();
      if (method === 'off') { window.memoryInstance.off('.queued'); }
      else { window.memoryInstance.reset(); }
      await window.nextTask();
      return window.memoryCalls;
    }, method);
    assert.equal(calls, 0);
    const retained = await countRetainedElements();
    t.diagnostic(`Retained cancelled callback elements after full GC: ${retained}`);
    assert.equal(retained, 0);
  });
}

for (const method of ['off', 'reset']) {
  test(`${method} cancels callbacks that are already queued`, async () => {
    const calls = await page.evaluate(async (method) => {
      const instance = new window.Winkblue();
      let count = 0;
      instance.on('.pending', () => { count++; });
      document.body.innerHTML = '<div class="pending"></div>';
      await Promise.resolve();
      if (method === 'off') instance.off('.pending');
      else instance.reset();
      await window.nextTask();
      return count;
    }, method);
    assert.equal(calls, 0);
  });
}

test('on finds existing matches without a later DOM mutation', {
  todo: 'P3: schedule an initial scan when a subscription is registered',
}, async () => {
  const calls = await page.evaluate(async () => {
    document.body.innerHTML = '<div id="existing" class="target"></div>';
    window.watch('.target', 'found');
    await window.nextTask();
    return window.calls;
  });
  assert.deepEqual(calls, ['found:existing']);
});
