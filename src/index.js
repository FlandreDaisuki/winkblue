export class Winkblue {
  static new() {
    return new Winkblue();
  }

  constructor() {
    /**
     * @private
     * @type {Record<string, Set<{cb: Function; stop: () => void}>>}
     */
    this._internal_selector_mem = Object.create(null);

    this.option = {
      /** triggers callback if the element had been removed then attached back on document */
      forgetHiddenElement: false,
    };
  }

  /**
   * @param {string} selector
   * @param {(el: Element) => any} cb
   */
  on(selector, cb) {
    let visitedElSet = new WeakSet();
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

    const mo = new MutationObserver(() => {
      const visitingEls = document.querySelectorAll(selector);

      for (const el of visitingEls) {
        if (el && !visitedElSet.has(el)) {
          visitedElSet.add(el);
          pendingEls.push(el);
        }
      }

      if (this.option.forgetHiddenElement) {
        visitedElSet = new WeakSet(visitingEls);
      }
      if (active && timer === undefined && queueHead < pendingEls.length) {
        timer = setTimeout(flush, 0);
      }
    });
    mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true });

    if (!this._internal_selector_mem[selector]) { this._internal_selector_mem[selector] = new Set(); }
    this._internal_selector_mem[selector].add({
      cb,
      stop: () => {
        active = false;
        mo.disconnect();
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
    const rSet = this._internal_selector_mem[selector];
    if (!rSet) { return; }

    if (cb) {
      const found = Array.from(rSet).find((r) => r.cb === cb);
      if (!found) { return; }

      found.stop();
      rSet.delete(found);
    }
    else {
      for (const r of rSet) {
        r.stop();
        rSet.delete(r);
      }
    }
  }

  reset() {
    for (const selector of Object.keys(this._internal_selector_mem)) {
      const rSet = this._internal_selector_mem[selector];
      for (const r of rSet) {
        r.stop();
      }
    }
    this._internal_selector_mem = Object.create(null);
  }
}

export const winkblue = Winkblue.new();
