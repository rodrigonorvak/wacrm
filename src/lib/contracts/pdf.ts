import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';

const PAGE = { width: 595.28, height: 841.89, margin: 56 };

/** Drops characters the standard (WinAnsi) font cannot draw. */
function encodable(font: PDFFont, text: string): string {
  let out = '';
  for (const char of text.replace(/\t/g, '    ')) {
    try {
      font.widthOfTextAtSize(char, 10);
      out += char;
    } catch {
      out += char === '\u2013' || char === '\u2014' ? '-' : '';
    }
  }
  return out;
}

function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    while (font.widthOfTextAtSize(line, size) > width && line.length > 1) {
      let cut = line.length - 1;
      while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > width) cut--;
      lines.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Plain contract PDF from text. Lines starting with "# " become bold
 * headings; blank lines become paragraph breaks.
 */
export async function contractPdf(title: string, body: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('Malybo CRM');
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const width = PAGE.width - PAGE.margin * 2;
  let page = doc.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - PAGE.margin;

  const ensure = (height: number) => {
    if (y - height < PAGE.margin) {
      page = doc.addPage([PAGE.width, PAGE.height]);
      y = PAGE.height - PAGE.margin;
    }
  };

  for (const rawLine of body.replace(/\r/g, '').split('\n')) {
    const heading = rawLine.startsWith('# ');
    const font = heading ? bold : regular;
    const size = heading ? 12 : 10.5;
    const leading = size * 1.45;
    const text = encodable(font, heading ? rawLine.slice(2) : rawLine).trim();
    if (!text) {
      y -= leading * 0.6;
      continue;
    }
    if (heading) y -= 6;
    for (const line of wrap(font, text, size, width)) {
      ensure(leading);
      page.drawText(line, { x: PAGE.margin, y: y - size, size, font, color: rgb(0.1, 0.1, 0.12) });
      y -= leading;
    }
    if (heading) y -= 2;
  }
  return doc.save();
}
