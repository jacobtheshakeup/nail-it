// Share links: the layout JSON, UTF-8, base64url, in the URL hash as #layout=...
// Works in browsers and in Node 18+ (TextEncoder, btoa and atob are global in both).

const PREFIX = 'layout=';

export function base64UrlEncode(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(b64) {
  let s = String(b64).trim().replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

// Layout object -> "layout=..." (no leading #).
export function encodeLayoutHash(layoutObject) {
  return PREFIX + base64UrlEncode(JSON.stringify(layoutObject));
}

// Accepts "#layout=...", "layout=...", a full URL containing it, or just the base64url text.
// Returns the parsed JSON object, or null if there is no layout in it. Throws if it is broken.
export function decodeLayoutHash(input) {
  if (!input) return null;
  let s = String(input).trim();
  const hashAt = s.indexOf('#');
  if (hashAt >= 0) s = s.slice(hashAt + 1);
  // allow other hash params next to layout=, separated by &
  const part = s.split('&').find((p) => p.startsWith(PREFIX));
  if (part) {
    const json = base64UrlDecode(decodeURIComponent(part.slice(PREFIX.length)));
    return JSON.parse(json);
  }
  // Bare base64url text: only accept it if it really decodes to a JSON object.
  if (/^[A-Za-z0-9_-]+$/.test(s) && s.length > 8) {
    try {
      const json = base64UrlDecode(s);
      if (json.trim().startsWith('{')) return JSON.parse(json);
    } catch (e) {
      return null;
    }
  }
  return null;
}

// Base URL of the app plus the hash. base may or may not end in "/" or "index.html".
export function makeShareUrl(baseUrl, layoutObject) {
  const base = String(baseUrl).split('#')[0];
  return `${base}#${encodeLayoutHash(layoutObject)}`;
}
