// Small on-screen debug log, so problems on the phone can be copied and reported.

const MAX = 400;
const entries = [];
const listeners = new Set();
const t0 = Date.now();

function fmtArg(a) {
  if (a instanceof Error) return `${a.name}: ${a.message}`;
  if (typeof a === 'object') {
    try {
      return JSON.stringify(a);
    } catch (e) {
      return String(a);
    }
  }
  return String(a);
}

export function log(level, ...args) {
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const line = `[${secs}s] ${level.toUpperCase()} ${args.map(fmtArg).join(' ')}`;
  entries.push(line);
  if (entries.length > MAX) entries.splice(0, entries.length - MAX);
  if (level === 'error') console.error(...args);
  else if (level === 'warn') console.warn(...args);
  else console.log(...args);
  listeners.forEach((fn) => {
    try {
      fn(line);
    } catch (e) {
      /* ignore listener errors */
    }
  });
}

export const info = (...a) => log('info', ...a);
export const warn = (...a) => log('warn', ...a);
export const error = (...a) => log('error', ...a);

export function logText() {
  return entries.join('\n');
}

export function clearLog() {
  entries.length = 0;
  listeners.forEach((fn) => fn(null));
}

export function onLog(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function installGlobalHandlers() {
  window.addEventListener('error', (e) => log('error', 'Uncaught:', e.message, e.filename ? `${e.filename.split('/').pop()}:${e.lineno}` : ''));
  window.addEventListener('unhandledrejection', (e) => log('error', 'Unhandled promise:', e.reason));
  log('info', 'Nail It started.', navigator.userAgent);
}
