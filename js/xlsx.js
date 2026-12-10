// Reads an .xlsx workbook (Excel, Numbers "Export to Excel") into plain rows, with no library:
// the browser unzips it (DecompressionStream) and the sheet XML is parsed with DOMParser.
// Returns { 'Sheet name': [['cell', 'cell', …], …] }, every cell as text.

const decoder = new TextDecoder();
const u16 = (view, at) => view.getUint16(at, true);
const u32 = (view, at) => view.getUint32(at, true);

// The zip's central directory: name → { method, size, offset }
function zipEntries(buffer) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && u32(view, end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('This is not an .xlsx file.');
  const entries = new Map();
  let at = u32(view, end + 16);
  for (let i = 0; i < u16(view, end + 10); i += 1) {
    const nameLength = u16(view, at + 28);
    const name = decoder.decode(new Uint8Array(buffer, at + 46, nameLength));
    entries.set(name, { method: u16(view, at + 10), size: u32(view, at + 20), offset: u32(view, at + 42) });
    at += 46 + nameLength + u16(view, at + 30) + u16(view, at + 32);
  }
  return entries;
}

async function readEntry(buffer, entry) {
  const view = new DataView(buffer);
  const start = entry.offset + 30 + u16(view, entry.offset + 26) + u16(view, entry.offset + 28);
  const bytes = new Uint8Array(buffer, start, entry.size);
  if (entry.method === 0) return decoder.decode(bytes);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

const xml = (text) => new DOMParser().parseFromString(text, 'application/xml');
const all = (node, tag) => [...node.getElementsByTagName(tag)];
const textOf = (node) => all(node, 't').map((t) => t.textContent).join('');

// 'C12' → 2 (0-based column)
function columnIndex(ref) {
  const letters = /^[A-Z]+/.exec(ref || '')?.[0] || 'A';
  return [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
}

/** { sheet name: rows } for a chosen .xlsx File (or Blob). */
export async function readWorkbook(file) {
  const buffer = await file.arrayBuffer();
  const entries = zipEntries(buffer);
  const read = async (name) => (entries.has(name) ? readEntry(buffer, entries.get(name)) : null);
  const workbook = await read('xl/workbook.xml');
  if (!workbook) throw new Error('This is not an .xlsx workbook.');
  const shared = await read('xl/sharedStrings.xml');
  const strings = shared ? all(xml(shared), 'si').map(textOf) : [];
  const rels = xml(await read('xl/_rels/workbook.xml.rels') || '<r/>');
  const target = new Map(all(rels, 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const sheets = {};
  for (const sheet of all(xml(workbook), 'sheet')) {
    const rid = sheet.getAttribute('r:id') || sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const path = (target.get(rid) || '').replace(/^\/?(xl\/)?/, 'xl/');
    const body = await read(path);
    if (!body) continue;
    sheets[sheet.getAttribute('name')] = all(xml(body), 'row').map((row) => {
      const cells = [];
      all(row, 'c').forEach((c) => {
        const type = c.getAttribute('t');
        const value = c.getElementsByTagName('v')[0]?.textContent ?? '';
        let text = value;
        if (type === 's') text = strings[Number(value)] ?? '';
        else if (type === 'inlineStr') text = textOf(c);
        cells[columnIndex(c.getAttribute('r'))] = text;
      });
      return Array.from(cells, (cell) => (cell ?? '').trim());
    });
  }
  return sheets;
}
