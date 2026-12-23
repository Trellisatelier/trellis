/** The cells of a data file. A cell in quotes may hold commas, line breaks and doubled quotes. */
export function cells(text: string, by: string, most: number): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  const end = () => { row.push(cell.trim()); cell = ''; if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < text.length && rows.length < most; i++) {
    const c = text[i]!;
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === by) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') end();
    else if (c !== '\r' && c !== '\uFEFF') cell += c;
  }
  if (rows.length < most) end();
  return rows;
}
