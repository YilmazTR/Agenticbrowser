// Reads and writes the bookmark file format that Chrome, Comet, Safari, Firefox and Edge can all exchange.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const point = (code, whole) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole);
const decode = text => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, number, name) =>
  hex ? point(parseInt(hex, 16), whole) : number ? point(Number(number), whole) : NAMED[name.toLowerCase()] ?? whole);
const encode = text => text.replace(/[&<>"]/g, c => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[c]};`);

function parse(html) {
  return [...html.matchAll(/<a\s[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)].map(([, url, title]) => {
    const address = decode(url);
    return { url: address, title: decode(title.replace(/<[^>]*>/g, '')).trim().slice(0, 300) || address };
  });
}

function write(bookmarks) {
  return `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n${
    bookmarks.map(b => `    <DT><A HREF="${encode(b.url)}">${encode(b.title)}</A>\n`).join('')}</DL><p>\n`;
}

module.exports = { parse, write };
