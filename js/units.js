// Units: everything is stored in centimetres. Inches are only for input and display.
// Pure module, no DOM, so it runs in Node for the tests.

export const CM_PER_IN = 2.54;

export function toUnit(cm, unit) {
  return unit === 'in' ? cm / CM_PER_IN : cm;
}

export function fromUnit(value, unit) {
  return unit === 'in' ? value * CM_PER_IN : value;
}

// Parse a length typed by the user. Returns centimetres, null for an empty field,
// or NaN when the text cannot be read.
// Accepts: "12", "12.5", "12,5" (Polish keyboards), "57 3/8", "57-3/8", "3/8",
// and an optional unit suffix that overrides the current unit: "145cm", "57in", '57"', "1450mm".
export function parseLength(text, unit = 'cm') {
  if (text === null || text === undefined) return null;
  let s = String(text).trim().toLowerCase();
  if (s === '') return null;
  let u = unit;
  const suffix = s.match(/(mm|cm|in|inch|inches|")\s*$/);
  if (suffix) {
    const sfx = suffix[1];
    u = sfx === 'mm' ? 'mm' : sfx === 'cm' ? 'cm' : 'in';
    s = s.slice(0, suffix.index).trim();
  }
  s = s.replace(/,/g, '.');
  let value;
  // whole and fraction: "57 3/8" or "57-3/8"
  let m = s.match(/^(-?\d+(?:\.\d+)?)[\s-]+(\d+)\s*\/\s*(\d+)$/);
  if (m) {
    const whole = parseFloat(m[1]);
    const frac = parseInt(m[2], 10) / parseInt(m[3], 10);
    value = whole < 0 ? whole - frac : whole + frac;
  } else if ((m = s.match(/^(-?)(\d+)\s*\/\s*(\d+)$/))) {
    value = (m[1] ? -1 : 1) * (parseInt(m[2], 10) / parseInt(m[3], 10));
  } else if (/^-?(\d+\.?\d*|\.\d+)$/.test(s)) {
    value = parseFloat(s);
  } else {
    return NaN;
  }
  if (!Number.isFinite(value)) return NaN;
  if (u === 'mm') return value / 10;
  return fromUnit(value, u);
}

// Round to what a tape measure shows: 0.5 cm, or 1/8 inch.
export function roundForTape(cm, unit) {
  if (unit === 'in') {
    const eighths = Math.round(toUnit(cm, 'in') * 8 + 1e-9);
    return eighths / 8;
  }
  return Math.round(cm * 2 + 1e-9) / 2;
}

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

// Inches as a tape-friendly string, for example 57.375 -> "57 3/8".
export function inchesToFraction(inches) {
  const neg = inches < 0;
  const eighths = Math.round(Math.abs(inches) * 8 + 1e-9);
  const whole = Math.floor(eighths / 8);
  let num = eighths % 8;
  let den = 8;
  let text;
  if (num === 0) {
    text = String(whole);
  } else {
    const g = gcd(num, den);
    num /= g;
    den /= g;
    text = whole === 0 ? `${num}/${den}` : `${whole} ${num}/${den}`;
  }
  return (neg && eighths !== 0 ? '-' : '') + text;
}

// Format a length for display, rounded for a tape measure.
export function formatLength(cm, unit, { suffix = true } = {}) {
  if (cm === null || cm === undefined || !Number.isFinite(cm)) return '';
  let text;
  if (unit === 'in') {
    text = inchesToFraction(toUnit(cm, 'in'));
  } else {
    const r = roundForTape(cm, 'cm');
    text = Number.isInteger(r) ? String(r) : r.toFixed(1);
    if (text === '-0') text = '0';
  }
  return suffix ? `${text} ${unit === 'in' ? 'in' : 'cm'}` : text;
}

// Value to put back into an input field (decimal, a little more precise than the tape rounding).
export function formatInput(cm, unit) {
  if (cm === null || cm === undefined || !Number.isFinite(cm)) return '';
  const v = toUnit(cm, unit);
  // Inches: exact eighths keep 3 decimals (57.375), anything else shows 2 (125.98).
  const exactEighth = Math.abs(v * 8 - Math.round(v * 8)) < 1e-4;
  const places = unit === 'in' ? (exactEighth ? 3 : 2) : 1;
  const f = Math.pow(10, places);
  let r = Math.round(v * f) / f;
  if (Object.is(r, -0)) r = 0;
  return String(r);
}

export function unitLabel(unit) {
  return unit === 'in' ? 'in' : 'cm';
}
