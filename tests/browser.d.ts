import type { BrowserState } from './e2e.test.mjs';

declare global {
  interface Window extends BrowserState {}
}
