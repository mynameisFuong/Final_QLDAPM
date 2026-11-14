import { Workbook } from 'exceljs';
import JSZip from 'jszip';
import { deflateSync } from 'zlib';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Buffer) {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

export function pngImage(width: number, height: number, shade = 0): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 0;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width, shade)]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function jpegImage(width: number, height: number, tag = 0): Buffer {
  const frame = Buffer.alloc(13);
  frame.set([0xff, 0xc0, 0x00, 0x0b, 0x08]);
  frame.writeUInt16BE(height, 5);
  frame.writeUInt16BE(width, 7);
  frame.set([0x01, 0x01, 0x11, 0x00], 9);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xfe, 0x00, 0x04, tag, tag]),
    frame,
    Buffer.from([0xff, 0xd9]),
  ]);
}

export type FixtureCell = string | number | null | { picture: Buffer };

export interface AnchoredPicture {
  row: number;
  column: number;
  image: Buffer;
  colOff?: number;
  rowOff?: number;
}

export interface FixtureOptions {
  header: string[];
  rows: FixtureCell[][];
  anchored?: AnchoredPicture[];
  style?: 'rich' | 'wps';
  extraSheet?: boolean;
}

const extensionOf = (image: Buffer) =>
  image[0] === 0xff ? 'jpeg' : image[0] === 0x89 ? 'png' : 'bin';

const isPicture = (cell: FixtureCell): cell is { picture: Buffer } =>
  typeof cell === 'object' && cell !== null;

export async function pictureWorkbook(options: FixtureOptions) {
  const book = new Workbook();
  const sheet = book.addWorksheet('Khách hàng');
  sheet.addRow(options.header);
  const pictures: { address: string; image: Buffer }[] = [];
  const wps = options.style === 'wps';
  options.rows.forEach((row, rowIndex) => {
    sheet.addRow(
      row.map((cell, columnIndex) => {
        if (!isPicture(cell)) return cell;
        const address = `${String.fromCharCode(65 + columnIndex)}${rowIndex + 2}`;
        pictures.push({ address, image: cell.picture });
        return wps
          ? { formula: `_xlfn.DISPIMG("ID_${pictures.length}",1)`, result: '' }
          : { error: '#VALUE!' };
      }),
    );
  });
  for (const item of options.anchored ?? []) {
    const id = book.addImage({
      buffer: item.image as never,
      extension: extensionOf(item.image) as 'png' | 'jpeg',
    });
    sheet.addImage(id, {
      tl: {
        col: item.column - 1 + (item.colOff ?? 0),
        row: item.row - 1 + (item.rowOff ?? 0),
      },
      ext: { width: 40, height: 30 },
    });
  }
  if (options.extraSheet) book.addWorksheet('Khác');
  const buffer = Buffer.from(await book.xlsx.writeBuffer());
  if (!pictures.length) return buffer;
  const zip = await JSZip.loadAsync(buffer);
  const sheetPath = 'xl/worksheets/sheet1.xml';
  let xml = await zip.file(sheetPath)!.async('string');
  const distinct: Buffer[] = [];
  const indexOf = (image: Buffer) => {
    let index = distinct.findIndex((known) => known.equals(image));
    if (index < 0) index = distinct.push(image) - 1;
    return index;
  };
  const registered = pictures.map((item) => ({
    ...item,
    index: indexOf(item.image),
  }));
  if (!wps)
    for (const item of registered)
      xml = xml.replace(
        new RegExp(`<c r="${item.address}"`),
        `<c r="${item.address}" vm="${item.index + 1}"`,
      );
  zip.file(sheetPath, xml);
  const types = await zip.file('[Content_Types].xml')!.async('string');
  const rels = await zip.file('xl/_rels/workbook.xml.rels')!.async('string');
  const mediaName = (index: number) =>
    `xl/media/picture${index + 1}.${extensionOf(distinct[index])}`;
  distinct.forEach((image, index) => zip.file(mediaName(index), image));
  const defaults = ['png', 'jpeg']
    .filter((extension) => !types.includes(`Extension="${extension}"`))
    .map(
      (extension) =>
        `<Default Extension="${extension}" ContentType="image/${extension}"/>`,
    )
    .join('');
  const relationship = (id: string, type: string, target: string) =>
    `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`;
  const relsHead = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const relsOpen =
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
  if (wps) {
    const items = registered
      .map(
        (item, position) =>
          `<etc:cellImage><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${position + 2}" name="ID_${position + 1}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${item.index + 1}"/></xdr:blipFill></xdr:pic></etc:cellImage>`,
      )
      .join('');
    zip.file(
      'xl/cellimages.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><etc:cellImages xmlns:etc="http://www.wps.cn/officeDocument/2017/etCustomData" xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${items}</etc:cellImages>`,
    );
    zip.file(
      'xl/_rels/cellimages.xml.rels',
      `${relsHead}${relsOpen}${distinct
        .map((_image, index) =>
          relationship(
            `rId${index + 1}`,
            'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
            `media/picture${index + 1}.${extensionOf(distinct[index])}`,
          ),
        )
        .join('')}</Relationships>`,
    );
    zip.file(
      '[Content_Types].xml',
      types.replace(
        '</Types>',
        `${defaults}<Override PartName="/xl/cellimages.xml" ContentType="application/vnd.wps-officedocument.cellimage+xml"/></Types>`,
      ),
    );
    zip.file(
      'xl/_rels/workbook.xml.rels',
      rels.replace(
        '</Relationships>',
        `${relationship('rId99', 'http://www.wps.cn/officeDocument/2020/cellImage', 'cellimages.xml')}</Relationships>`,
      ),
    );
    return zip.generateAsync({ type: 'nodebuffer' });
  }
  const bookNamespace =
    'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  zip.file(
    'xl/metadata.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><metadata ${bookNamespace} xmlns:xlrd="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata"><metadataTypes count="1"><metadataType name="XLRICHVALUE" minSupportedVersion="120000"/></metadataTypes><futureMetadata name="XLRICHVALUE" count="${distinct.length}">${distinct
      .map(
        (_image, index) =>
          `<bk><extLst><ext uri="{3e2802c4-a4d2-4d8b-9148-e3be6c30e623}"><xlrd:rvb i="${index}"/></ext></extLst></bk>`,
      )
      .join(
        '',
      )}</futureMetadata><valueMetadata count="${distinct.length}">${distinct
      .map((_image, index) => `<bk><rc t="1" v="${index}"/></bk>`)
      .join('')}</valueMetadata></metadata>`,
  );
  zip.file(
    'xl/richData/rdrichvalue.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><rvData xmlns="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata" count="${distinct.length}">${distinct
      .map((_image, index) => `<rv s="0"><v>${index}</v><v>5</v></rv>`)
      .join('')}</rvData>`,
  );
  zip.file(
    'xl/richData/rdrichvaluestructure.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><rvStructures xmlns="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata" count="1"><s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s></rvStructures>',
  );
  zip.file(
    'xl/richData/richValueRel.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><richValueRels xmlns="http://schemas.microsoft.com/office/spreadsheetml/2022/richvaluerel" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${distinct
      .map((_image, index) => `<rel r:id="rId${index + 1}"/>`)
      .join('')}</richValueRels>`,
  );
  zip.file(
    'xl/richData/_rels/richValueRel.xml.rels',
    `${relsHead}${relsOpen}${distinct
      .map((_image, index) =>
        relationship(
          `rId${index + 1}`,
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
          `../media/picture${index + 1}.${extensionOf(distinct[index])}`,
        ),
      )
      .join('')}</Relationships>`,
  );
  zip.file(
    '[Content_Types].xml',
    types.replace(
      '</Types>',
      `${defaults}<Override PartName="/xl/metadata.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml"/><Override PartName="/xl/richData/richValueRel.xml" ContentType="application/vnd.ms-excel.richvaluerel+xml"/><Override PartName="/xl/richData/rdrichvalue.xml" ContentType="application/vnd.ms-excel.rdrichvalue+xml"/><Override PartName="/xl/richData/rdrichvaluestructure.xml" ContentType="application/vnd.ms-excel.rdrichvaluestructure+xml"/></Types>`,
    ),
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    rels.replace(
      '</Relationships>',
      [
        relationship(
          'rId90',
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships/sheetMetadata',
          'metadata.xml',
        ),
        relationship(
          'rId91',
          'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValue',
          'richData/rdrichvalue.xml',
        ),
        relationship(
          'rId92',
          'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValueStructure',
          'richData/rdrichvaluestructure.xml',
        ),
        relationship(
          'rId93',
          'http://schemas.microsoft.com/office/2022/10/relationships/richValueRel',
          'richData/richValueRel.xml',
        ),
        '</Relationships>',
      ].join(''),
    ),
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}
