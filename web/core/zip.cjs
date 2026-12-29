// Workspace backups as ZIP files, for a page: the same two entries electron/zip.cjs writes and
// unzip.cjs reads, with the browser's own compression.
const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
async function through(bytes, stream) {
  const answer = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await answer.arrayBuffer());
}
const LOCAL = 0x04034b50,
  CENTRAL = 0x02014b50,
  END = 0x06054b50;

/** @param {{ name: string, data: Uint8Array }[]} entries */
async function writeZip(entries, date = new Date()) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day =
      (Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const parts = [],
    centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const title = new TextEncoder().encode(name);
    // An older Safari cannot compress; every ZIP tool reads an entry that is not, too.
    let body = data,
      method = 0;
    try {
      body = await through(data, new CompressionStream('deflate-raw'));
      method = 8;
    } catch {
      /* kept as it is */
    }
    const head = (view, at) => {
      view.setUint16(at, 0x0800, true);
      view.setUint16(at + 2, method, true);
      view.setUint16(at + 4, time, true);
      view.setUint16(at + 6, day, true);
      view.setUint32(at + 8, crc32(data), true);
      view.setUint32(at + 12, body.length, true);
      view.setUint32(at + 16, data.length, true);
      view.setUint16(at + 20, title.length, true);
    };
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, LOCAL, true);
    local.setUint16(4, 20, true);
    head(local, 6);
    parts.push(local, title, body);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, CENTRAL, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    head(central, 8);
    central.setUint32(42, offset, true);
    centrals.push(central, title);
    offset += 30 + title.length + body.length;
  }
  const size = centrals.reduce((sum, part) => sum + part.byteLength, 0),
    end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, END, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Uint8Array(await new Blob([...parts, ...centrals, end]).arrayBuffer());
}

/** What is in a ZIP file: small ones only, all of it in memory. */
async function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = bytes.length - 22;
  while (at >= 0 && view.getUint32(at, true) !== END) at--;
  if (at < 0) throw new Error('ZIP');
  const count = view.getUint16(at + 10, true),
    found = new Map();
  let p = view.getUint32(at + 16, true);
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== CENTRAL) throw new Error('ZIP');
    const method = view.getUint16(p + 10, true),
      crc = view.getUint32(p + 16, true),
      packed = view.getUint32(p + 20, true),
      length = view.getUint32(p + 24, true),
      title = view.getUint16(p + 28, true),
      local = view.getUint32(p + 42, true),
      name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + title)),
      from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true),
      body = bytes.subarray(from, from + packed);
    if (method !== 0 && method !== 8) throw new Error('ZIP');
    const data = method ? await through(body, new DecompressionStream('deflate-raw')) : body;
    if (data.length !== length || crc32(data) !== crc) throw new Error('ZIP');
    found.set(name, data);
    p += 46 + title + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
  return found;
}

module.exports = { writeZip, readZip };
