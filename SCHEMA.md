# Nail It layout JSON (version 1)

A layout describes one wall, an optional piece of furniture, the paintings and how they are arranged. The app turns it into nail positions. The same JSON is used for saved layouts, JSON export and import, and share links.

## Coordinates and units

- `x` is the distance from the LEFT reference point, along the wall, to the right.
- `y` is the height above the floor.
- Every length is in centimetres, unless the file sets `"lengthUnit": "in"`.
- Positions of paintings (`x`, `y`) are the CENTER of the painting.

## Smallest useful layout

One painting, centered on a 250 cm wall, middle at 145 cm:

```json
{ "name": "Hallway", "wall": { "width": 250 }, "paintings": [ { "width": 40, "height": 50, "hanger": { "type": "wire", "drop": 8 } } ] }
```

Everything left out gets a default (listed below).

## Full example: couch wall

Door trim on the left, room corner on the right, a 190 cm couch, three paintings in a row 22 cm above the couch back:

```json
{
  "v": 1,
  "name": "Couch wall",
  "unit": "cm",
  "wall": { "width": 320, "leftRef": "door trim", "rightRef": "corner" },
  "furniture": { "label": "Couch", "left": 65, "width": 190, "top": 85 },
  "arrangement": { "type": "row", "gap": 8, "align": "center", "anchor": "furniture", "furnitureGap": 22 },
  "paintings": [
    { "label": "A", "width": 40, "height": 50, "hanger": { "type": "wire", "drop": 8 } },
    { "label": "B", "width": 60, "height": 80, "hanger": { "type": "drings", "drop": 10, "spacing": 40 } },
    { "label": "C", "width": 40, "height": 50, "hanger": { "type": "sawtooth", "drop": 2 } }
  ]
}
```

Nails: 1 at x 102, y 164. 2 at x 140, y 177. 3 at x 180, y 177. 4 at x 218, y 170.

## Fields

### Top level

- `v`: schema version, `1`. Optional.
- `name`: text shown in the app and in the saved list. Default `"My wall"`.
- `unit`: `"cm"` or `"in"`. The unit the app SHOWS. Default `"cm"`.
- `lengthUnit`: `"cm"` or `"in"`. The unit of every length IN THIS FILE. Default `"cm"`. With `"in"`, the app converts everything to cm when it loads. Links made by the app always use cm.

### wall

- `width` (required): distance between the two reference points, measured along the floor. Default 300 if missing.
- `height`: floor to ceiling. Optional, only used for the drawing and for warnings.
- `leftRef`, `rightRef`: what the two reference points are, in plain words, for example `"door trim"` and `"corner"`. Default `"left corner"` and `"right corner"`. These words appear in the AR instructions and the nail table.

### furniture (optional)

Leave it out, or set it to `null`, for a bare wall.

- `label`: for example `"Couch"`. Default `"Furniture"`.
- `left`: x of the furniture's left edge, from the left reference point. If missing, the furniture is centered on the wall.
- `width`: its width along the wall.
- `top`: height of its top above the floor (for a couch, the top of the back).

Furniture is drawn as an outline in the 2D plan and in AR, so the calibration can be checked against the real thing. It is needed for `"anchor": "furniture"`.

### arrangement

- `type`: `"single"`, `"row"`, `"grid"` or `"custom"`. Default `"single"` for one painting, otherwise `"row"`.
  - `single`: only the first painting is placed.
  - `row`: paintings left to right in list order, with equal gaps.
  - `grid`: filled row by row, left to right, in list order. Each column is as wide as its widest painting, each row as tall as its tallest. Paintings are centered in their column.
  - `custom`: every painting has its own `x` and `y` (center).
- `gap`: horizontal gap between frames (row and grid). Default 8.
- `rowGap`: vertical gap between grid rows. Default: same as `gap`.
- `rows`, `cols`: grid shape. If one is missing it is worked out from the number of paintings. If there are more paintings than cells, rows are added.
- `align`: `"center"`, `"top"` or `"bottom"`. In a row: line up the centers, the tops or the bottoms. In a grid: the same, inside each row. Default `"center"`.
- `anchor`: where the group sits. `"wall"` (default) or `"furniture"`.
- With `"anchor": "wall"`:
  - `centerY`: floor to the middle of the group (the middle of its bounding box). Default 145, the gallery standard (about 57 in).
  - `centerX`: middle of the group, from the left reference point. `null` or missing means the middle of the wall.
- With `"anchor": "furniture"`:
  - The group is centered horizontally on the furniture.
  - `furnitureGap`: from the top of the furniture to the bottom edge of the group. Default 22.
  - `centerX` and `centerY` are ignored. If no furniture is set, the app falls back to the wall position and shows a warning.
- In `custom`, the typed positions win. Paintings without `x` or `y` start at their row position.

### paintings (list)

Order matters: left to right for a row, row by row for a grid.

- `label`: short name, for example `"A"` or `"Mirror"`. Default A, B, C and so on.
- `width`, `height`: outside size of the frame.
- `hanger`:
  - `type`: `"wire"`, `"drings"` or `"sawtooth"`. Also accepted: `"d-rings"`, `"hooks"`, `"two-hooks"` (all mean drings) and `"hook"`, `"single-hook"` (mean sawtooth).
  - `drop`: from the top of the frame down to where the nail sits:
    - wire: down to the wire at the middle, pulled up tight toward the top of the frame.
    - drings: down to the top of the rings.
    - sawtooth: down to the teeth of the hook.
  - `spacing` (drings only): center to center distance between the two rings.
- `x`, `y`: center of the painting. Only used with `"type": "custom"`.

## Nail math

- Top of a painting = center y + height / 2.
- Nail height = top of the painting - drop.
- Wire and sawtooth: one nail at the painting's center x.
- D-rings: two nails, at center x - spacing / 2 and center x + spacing / 2.
- Nails are numbered in painting order, left ring before right ring.
- The app rounds what it shows to 0.5 cm or 1/8 in, like a tape measure.

## Share links

Format: the app URL, then `#layout=`, then the layout JSON encoded as UTF-8 and base64url (normal base64 with `+` changed to `-`, `/` changed to `_`, and the `=` padding removed).

When the app opens a link it loads the layout, keeps the layout that was open before in Saved as "Previous layout (auto backup)", shows the Plan tab, and removes the hash from the address bar.

### Make a link with the script

```sh
node make-link.mjs examples/couch-wall.json https://jacobtheshakeup.github.io/REPO/
cat layout.json | node make-link.mjs - https://jacobtheshakeup.github.io/REPO/
node make-link.mjs decode "https://jacobtheshakeup.github.io/REPO/#layout=..."
```

The first two print the link and then every nail position in words, ready to paste in a chat. `decode` prints the JSON inside a link. The base URL can also come from the `NAIL_IT_URL` environment variable.

### Make a link by hand in a shell

```sh
JSON='{"name":"Hallway","wall":{"width":250},"paintings":[{"width":40,"height":50,"hanger":{"type":"wire","drop":8}}]}'
printf '%s' "$JSON" | base64 | tr -d '\n' | tr '+/' '-_' | tr -d '='
```

That prints the part after `#layout=`. For the Hallway JSON above it is:

```
eyJuYW1lIjoiSGFsbHdheSIsIndhbGwiOnsid2lkdGgiOjI1MH0sInBhaW50aW5ncyI6W3sid2lkdGgiOjQwLCJoZWlnaHQiOjUwLCJoYW5nZXIiOnsidHlwZSI6IndpcmUiLCJkcm9wIjo4fX1dfQ
```

## Example from the brief: a row of three on a 320 cm wall

File: `examples/row-of-three.json`. Three wire-hung paintings, 8 cm gaps, centered on the wall, middle at 145 cm.

```json
{
  "v": 1,
  "name": "Row of three",
  "unit": "cm",
  "wall": { "width": 320, "height": 260, "leftRef": "left corner", "rightRef": "right corner" },
  "arrangement": { "type": "row", "gap": 8, "align": "center", "anchor": "wall", "centerX": null, "centerY": 145 },
  "paintings": [
    { "label": "A", "width": 50, "height": 70, "hanger": { "type": "wire", "drop": 12 } },
    { "label": "B", "width": 70, "height": 90, "hanger": { "type": "wire", "drop": 15 } },
    { "label": "C", "width": 50, "height": 70, "hanger": { "type": "wire", "drop": 12 } }
  ]
}
```

Nails: 1 at x 92, y 168. 2 at x 160, y 175. 3 at x 228, y 168.

Share hash (add it to the end of the app URL):

```
#layout=eyJ2IjoxLCJuYW1lIjoiUm93IG9mIHRocmVlIiwidW5pdCI6ImNtIiwid2FsbCI6eyJ3aWR0aCI6MzIwLCJoZWlnaHQiOjI2MCwibGVmdFJlZiI6ImxlZnQgY29ybmVyIiwicmlnaHRSZWYiOiJyaWdodCBjb3JuZXIifSwiYXJyYW5nZW1lbnQiOnsidHlwZSI6InJvdyIsImdhcCI6OCwiYWxpZ24iOiJjZW50ZXIiLCJhbmNob3IiOiJ3YWxsIiwiY2VudGVyWCI6bnVsbCwiY2VudGVyWSI6MTQ1fSwicGFpbnRpbmdzIjpbeyJsYWJlbCI6IkEiLCJ3aWR0aCI6NTAsImhlaWdodCI6NzAsImhhbmdlciI6eyJ0eXBlIjoid2lyZSIsImRyb3AiOjEyfX0seyJsYWJlbCI6IkIiLCJ3aWR0aCI6NzAsImhlaWdodCI6OTAsImhhbmdlciI6eyJ0eXBlIjoid2lyZSIsImRyb3AiOjE1fX0seyJsYWJlbCI6IkMiLCJ3aWR0aCI6NTAsImhlaWdodCI6NzAsImhhbmdlciI6eyJ0eXBlIjoid2lyZSIsImRyb3AiOjEyfX1dfQ
```

## Inches example

All lengths below are inches because of `lengthUnit`, and the app will show inches because of `unit`:

```json
{
  "name": "Bedroom",
  "unit": "in",
  "lengthUnit": "in",
  "wall": { "width": 126, "leftRef": "window trim", "rightRef": "corner" },
  "arrangement": { "type": "single", "centerY": 57 },
  "paintings": [ { "label": "Print", "width": 24, "height": 36, "hanger": { "type": "drings", "drop": 4, "spacing": 16 } } ]
}
```
