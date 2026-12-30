/** @param {string} selector */
function observeSelector(selector) {
  /** @type {WeakMap<Element, number>} */
  const lastSeen = new WeakMap();
  const group = {
    lastId: 0,
    /** @type {Set<{id: number; cb: Function; enqueue: (el: Element) => void; stop: () => void}>} */
    subscriptions: new Set(),
    observer: new MutationObserver(() => {
      const { lastId, subscriptions } = group;
      const matches = document.querySelectorAll(selector);
      const length = matches.length;
      for (let i = 0; i < length; i++) {
        const el = matches[i];
        // Each scan covers all current subscriptions. Only newer IDs need this element again.
        const seenThrough = lastSeen.get(el) ?? 0;
        if (seenThrough === lastId) { continue; }
        lastSeen.set(el, lastId);
        for (const sub of subscriptions) {
          if (sub.id > seenThrough) { sub.enqueue(el); }
        }
      }
    }),
  };
  group.observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
  return group;
}

export class Winkblue {
  static new() {
    return new Winkblue();
  }

  constructor() {
    /**
     * @private
     * @type {Record<string, ReturnType<typeof observeSelector>>}
     */
    this._internal_selector_mem = Object.create(null);
  }

  /**
   * @param {string} selector
   * @param {(el: Element) => any} cb
   */
  on(selector, cb) {
    const group = this._internal_selector_mem[selector] ??= observeSelector(selector);
    /** @type {(Element | undefined)[]} */
    let pendingEls = [];
    let queueHead = 0;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    let active = true;

    const flush = () => {
      timer = undefined;
      // A running callback can exceed this budget. Yield after it returns.
      const deadline = performance.now() + 4;
      while (queueHead < pendingEls.length) {
        const el = pendingEls[queueHead];
        pendingEls[queueHead++] = undefined;
        if (el) {
          try {
            cb(el);
          }
          catch (error) {
            reportError(error);
          }
        }
        if (!active || performance.now() >= deadline) { break; }
      }

      if (queueHead === pendingEls.length) {
        pendingEls.length = 0;
        queueHead = 0;
      }
      else if (active) {
        if (queueHead >= pendingEls.length / 2) {
          pendingEls = pendingEls.slice(queueHead);
          queueHead = 0;
        }
        timer = setTimeout(flush, 0);
      }
    };

    group.subscriptions.add({
      id: ++group.lastId,
      cb,
      enqueue: (el) => {
        pendingEls.push(el);
        if (timer === undefined) { timer = setTimeout(flush, 0); }
      },
      stop: () => {
        active = false;
        clearTimeout(timer);
        timer = undefined;
        pendingEls.length = 0;
        queueHead = 0;
      },
    });
  }

  /**
   * @param {string} selector
   * @param {(el: Element) => any} [cb]
   */
  off(selector, cb) {
    const group = this._internal_selector_mem[selector];
    if (!group) { return; }

    for (const sub of group.subscriptions) {
      if (cb && sub.cb !== cb) { continue; }
      sub.stop();
      group.subscriptions.delete(sub);
      if (cb) { break; }
    }
    if (group.subscriptions.size === 0) {
      group.observer.disconnect();
      delete this._internal_selector_mem[selector];
    }
  }

  reset() {
    for (const selector of Object.keys(this._internal_selector_mem)) {
      this.off(selector);
    }
  }
}

export const winkblue = Winkblue.new();
