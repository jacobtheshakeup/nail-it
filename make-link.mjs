#!/usr/bin/env node
// Make a Nail It share link from a layout JSON file, and print the nail positions.
//
//   node make-link.mjs layout.json https://jacobtheshakeup.github.io/nail-it/
//   cat layout.json | node make-link.mjs - https://jacobtheshakeup.github.io/nail-it/
//   node make-link.mjs decode "https://.../#layout=..."      (prints the JSON inside a link)
//
// The base URL can also come from the NAIL_IT_URL environment variable.
// See SCHEMA.md for the JSON format.

import { readFileSync } from 'node:fs';
import { normalizeLayout, computeLayout, serializeLayout } from './js/layout.js';
import { makeShareUrl, decodeLayoutHash } from './js/share.js';
import { formatLength } from './js/units.js';

const [, , first, second] = process.argv;

function usage(msg) {
  if (msg) console.error(msg);
  console.error('Usage: node make-link.mjs <layout.json or -> <base URL>');
  console.error('       node make-link.mjs decode <link>');
  process.exit(1);
}

if (!first) usage();

if (first === 'decode') {
  if (!second) usage('Give the link to decode.');
  const obj = decodeLayoutHash(second);
  if (!obj) usage('No #layout= found in that link.');
  console.log(JSON.stringify(obj, null, 2));
  process.exit(0);
}

const base = second || process.env.NAIL_IT_URL;
if (!base) usage('Missing the base URL of the app.');

let text;
try {
  text = first === '-' ? readFileSync(0, 'utf8') : readFileSync(first, 'utf8');
} catch (e) {
  usage(`Could not read ${first}: ${e.message}`);
}

let layout;
try {
  layout = normalizeLayout(JSON.parse(text));
} catch (e) {
  usage(`Not a valid layout: ${e.message}`);
}

const url = makeShareUrl(base, serializeLayout(layout));
const c = computeLayout(layout);
const u = layout.unit;

console.log(url);
console.log('');
console.log(`${layout.name}: wall ${formatLength(layout.wall.width, u)} from ${layout.wall.leftRef} to ${layout.wall.rightRef}`);
for (const n of c.nails) {
  const side = n.side === 'center' ? '' : ` (${n.side} ring)`;
  console.log(`  Nail ${n.n}, ${n.label}${side}: ${formatLength(n.x, u)} from ${layout.wall.leftRef}, ${formatLength(n.y, u)} up from the floor`);
}
for (const w of c.warnings) console.log(`  Warning: ${w}`);
for (const n of c.notes) console.log(`  Note: ${n}`);
