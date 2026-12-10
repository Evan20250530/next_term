/// <reference types="vite/client" />
import type { NextTermAPI } from '../shared/types';

declare global {
  interface Window {
    nextTerm: NextTermAPI;
  }
}
