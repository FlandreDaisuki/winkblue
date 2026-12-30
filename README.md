# winkblue

[![NPM Version](https://img.shields.io/npm/v/winkblue)](https://www.npmjs.com/package/winkblue)

A simple DOM observer which API compatible to [sentinel-js](https://github.com/muicss/sentineljs)

## Installation

### CDN

```html
<script src="https://unpkg.com/winkblue/dist/winkblue.umd.js"></script>
<script>
  const { winkblue } = Winkblue;

  // or

  const winkblue = new Winkblue.Winkblue();

  // or

  const winkblue = Winkblue.Winkblue.new();
</script>
```

### CDN + ESM

```html
<script type="importmap">
  {
    "imports": {
      "winkblue": "https://esm.sh/winkblue"
    }
  }
</script>

<script type="module">
  import { winkblue } from 'winkblue';

  // or

  import { Winkblue } from 'winkblue';
  const winkblue = new Winkblue();

  // or

  import { Winkblue } from 'winkblue';
  const winkblue = Winkblue.new();
</script>
```

## Usage

```js
// Start observing elements by class
winkblue.on('.dynamic-load-components', (el) => {
  // do something on `el`
});

// Stop observing elements by class
winkblue.off('.dynamic-load-components');

// Stop observing all elements
winkblue.reset();
```

### Callback execution

Each call to `on()` creates a subscription.
Each subscription calls its callback at most once for each matching element.
This rule also applies if you reinsert the element or restore a matching class.

Callbacks run asynchronously. Each subscription keeps callback order.

Each subscription uses one queue and at most one pending timer.
Each batch checks a 4 ms time budget after each callback.
The next batch uses a new timer.
Callbacks in a batch share one task.
Microtasks queued by a callback run after the batch returns.
A running callback must finish before another task can start.
Split long synchronous work into smaller tasks.

The library does not wait for promises returned by callbacks.
Asynchronous callback work can overlap.
Synchronous callback errors are reported through
[`reportError()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/reportError).
Later callbacks can still run.

`off()` cancels pending callbacks for the removed subscriptions.
`reset()` cancels all pending callbacks for that instance.
Both methods release queued element references.
A callback already running must finish.

The queue has no fixed entry limit.
Large bursts can retain many elements until their callbacks run or are cancelled.
A future limit needs an explicit overflow rule.

## Why?

1. sentinel-js can not find the `display: none;` elements.
2. sentinel-js can not trigger multiple times if multiple selectors match the same element.
3. sentinel-js can not work with multiple instances.

## Playground

1. [simple usage](https://flandredaisuki.github.io/winkblue/play/simple)
2. [hidden elements](https://flandredaisuki.github.io/winkblue/play/hidden)
3. [fizzbuzz](https://flandredaisuki.github.io/winkblue/play/fizzbuzz)
4. [multiple instance](https://flandredaisuki.github.io/winkblue/play/multi-instance)
5. [scattergun](https://flandredaisuki.github.io/winkblue/play/scattergun)

## Local browser tests

Run this command from the project directory:

```sh
docker compose run --rm e2e
```

Docker supplies Node.js, Puppeteer, and Chrome for Testing.
The tests load `src/index.js` through local HTTP and use the browser's native
`MutationObserver`. The container has no external network access.
You do not need to install Node.js or project packages on the host.

Tests marked TODO run against known defects. Their failures do not fail the command.
Other test failures return a non-zero exit code.

## LICENSE

[ISC](LICENSE)
