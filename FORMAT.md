# Map file format (version 1)

```json
{
  "format": "mindmap", "version": 1,
  "id": "optional, unique",
  "title": "", "subject": "", "section": "", "topic": "",
  "boxes": [{ "id": "b1", "text": "", "x": 0, "y": 0, "w": 200, "colour": "black", "ao": "ao1", "shape": "text",
              "detail": "", "detailSource": "", "added": false, "source": "" }],
  "arrows": [{ "id": "a1", "from": "b1", "to": "b2", "label": "", "direction": "forward", "colour": "black" }],
  "report": ["additions, corrections and things to check"]
}
```

**Boxes**
- `x`, `y`: centre of the box, on a page about 1900 wide. `w`: preferred width (optional). Heights are measured on screen and boxes are moved apart automatically.
- `text`: `**highlighted**`, `__underlined__`, `\n` for a new line.
- `colour`: black, teal, green, pink, blue, purple, red, orange.
- `ao`: `ao1`, `for`, `against`, `none`.
- `shape`: `text`, `title`, `outline`, `triangle` (exactly 3 short lines: top, bottom left, bottom right).
- `detail`, `detailSource`: hidden extra detail and its source, shown by tapping +.
- `added`: true for information that is not from the student's notes. `source` is then required.

**Arrows**: `direction` is `forward`, `back`, `both` or `none`. `from` and `to` must be box ids.

**Backup file**: `{ "format": "mindmap-backup", "version": 1, "date", "library", "maps": [...] }`
