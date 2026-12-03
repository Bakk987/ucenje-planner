import JSZip from 'jszip';
import sharp from 'sharp';
import { PDFDocument, StandardFonts } from 'pdf-lib';

export function solidPng(width: number, height: number, color = '#3366cc') {
  return sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer();
}
export function solidJpg(width: number, height: number, color = '#cc6633') {
  return sharp({ create: { width, height, channels: 3, background: color } }).jpeg().toBuffer();
}

/** Two-page PDF with text and one embedded image per page, plus a repeated "logo" on both pages. */
export async function makePdf(opts: { pages?: number; withLogo?: boolean } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const png = await doc.embedPng(await solidPng(400, 300));
  const jpg = await doc.embedJpg(await solidJpg(500, 320));
  const logo = await doc.embedPng(await solidPng(200, 200, '#00aa00'));
  const n = opts.pages ?? 2;
  for (let i = 0; i < n; i++) {
    const page = doc.addPage();
    page.drawText(`Page ${i + 1}: Photosynthesis converts light energy into chemical energy.`, { x: 40, y: 700, size: 12, font });
    page.drawImage(i % 2 === 0 ? png : jpg, { x: 40, y: 300, width: 400, height: 300 });
    if (opts.withLogo) page.drawImage(logo, { x: 500, y: 740, width: 40, height: 40 });
  }
  return Buffer.from(await doc.save());
}

export async function makeDocx() {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file(
    'word/document.xml',
    `<?xml version="1.0"?><w:document xmlns:w="w" xmlns:r="r" xmlns:a="a" xmlns:m="m"><w:body>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Stanica</w:t></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">Mitohondrij je </w:t></w:r><w:r><w:t>organela &amp; elektrana stanice.</w:t></w:r></w:p>
<w:p w:rsidR="00AB"/>
<w:p><w:r><w:drawing><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId5"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></w:drawing></w:r></w:p>
<w:p><w:r><w:t>Slika 1: Građa stanice</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Organela</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Funkcija</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:p><w:r><w:t>Ribosom</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Sinteza proteina</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:p><m:oMath><m:r><m:t>E=mc²</m:t></m:r></m:oMath></w:p>
</w:body></w:document>`,
  );
  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0"?><Relationships><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>`,
  );
  zip.file('word/media/image1.png', await solidPng(300, 200));
  return zip.generateAsync({ type: 'nodebuffer' });
}

export async function makePptx() {
  const zip = new JSZip();
  zip.file(
    'ppt/presentation.xml',
    `<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="257" r:id="rId3"/><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>`,
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<Relationships><Relationship Id="rId2" Type="x/slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="x/slide" Target="slides/slide2.xml"/></Relationships>`,
  );
  const slide = (title: string, body: string, img: boolean) =>
    `<p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree>
<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${title}</a:t></a:r></a:p></p:txBody></p:sp>
<p:sp><p:txBody><a:p><a:r><a:t>${body}</a:t></a:r></a:p></p:txBody></p:sp>
${img ? '<p:pic><p:blipFill><a:blip r:embed="rId9"/></p:blipFill></p:pic>' : ''}
<p:pic><p:blipFill><a:blip r:embed="rId8"/></p:blipFill></p:pic>
</p:spTree></p:cSld></p:sld>`;
  // presentation order: slide2.xml first, then slide1.xml
  zip.file('ppt/slides/slide2.xml', slide('Uvod', 'Newtonovi zakoni', true));
  zip.file('ppt/slides/slide1.xml', slide('Drugi zakon', 'F = m · a', false));
  const rels = (withNotes: boolean) =>
    `<Relationships><Relationship Id="rId8" Type="x/image" Target="../media/icon.png"/><Relationship Id="rId9" Type="x/image" Target="../media/diagram.png"/>${
      withNotes ? '<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>' : ''
    }</Relationships>`;
  zip.file('ppt/slides/_rels/slide2.xml.rels', rels(true));
  zip.file('ppt/slides/_rels/slide1.xml.rels', rels(false));
  zip.file('ppt/notesSlides/notesSlide1.xml', '<p:notes xmlns:p="p" xmlns:a="a"><a:p><a:r><a:t>Objasni inerciju.</a:t></a:r></a:p><a:p><a:r><a:t>1</a:t></a:r></a:p></p:notes>');
  zip.file('ppt/media/icon.png', await solidPng(32, 32));
  zip.file('ppt/media/diagram.png', await solidPng(600, 400));
  return zip.generateAsync({ type: 'nodebuffer' });
}
