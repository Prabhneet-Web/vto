// A shop's spreadsheet saved as CSV, for the importers (import-catalog.mjs, import-lenses.mjs, import-makeup.mjs): its rows, its
// column names in small letters, and a row's cell by its column ('' where the sheet has none). A cell may be quoted: "Round, gold" stays one.
import { readFileSync } from 'node:fs';

/** @param {string} file */
export function csv(file) {
  const rows = readFileSync(file, 'utf8').trim().split(/\r?\n/).map((line) => {
    const cells = [];
    let cell = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"' && quoted) (cell += '"'), i++;
      else if (ch === '"') quoted = !quoted;
      else if (ch === ',' && !quoted) cells.push(cell.trim()), (cell = '');
      else cell += ch;
    }
    return [...cells, cell.trim()];
  });
  const header = (rows.shift() ?? []).map((h) => h.toLowerCase());
  return { rows, header, col: (/** @type {string[]} */ row, /** @type {string} */ name) => row[header.indexOf(name)] ?? '' };
}
