// localStorage helpers. Every call is wrapped so private browsing or a full disk never breaks the app.

const KEY_CURRENT = 'nailit.current.v1';
const KEY_SAVED = 'nailit.saved.v1';

function read(key, fallback) {
  try {
    const s = localStorage.getItem(key);
    return s ? JSON.parse(s) : fallback;
  } catch (e) {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}

export function loadCurrent() {
  return read(KEY_CURRENT, null);
}

export function saveCurrent(layoutJson) {
  return write(KEY_CURRENT, layoutJson);
}

// Saved layouts: [{ name, savedAt, layout }], newest first.
export function listSaved() {
  const list = read(KEY_SAVED, []);
  return Array.isArray(list) ? list : [];
}

export function saveNamed(name, layoutJson) {
  const list = listSaved().filter((x) => x.name !== name);
  list.unshift({ name, savedAt: new Date().toISOString(), layout: layoutJson });
  return write(KEY_SAVED, list);
}

export function deleteSaved(name) {
  return write(KEY_SAVED, listSaved().filter((x) => x.name !== name));
}
