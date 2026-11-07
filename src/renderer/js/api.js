import { createMockBridge } from './dev-mock.js';

const native = typeof window !== 'undefined' ? window.giga : null;

export const isDesktop = Boolean(native);
export const api = native || createMockBridge();

export default api;
