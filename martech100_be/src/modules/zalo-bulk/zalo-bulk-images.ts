import { BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';
import { SaxesParser } from 'saxes';
import { Entry, fromBuffer } from 'yauzl';
import { zaloImageDimensions } from '../zalo-personal/zalo-image-metadata';
import {
  BULK_MAX_IMAGE_BYTES,
  BulkImageRejection,
  BulkParsedImage,
} from './zalo-bulk.types';

type Attributes = Record<string, string>;

interface XmlHandlers {
  open?(name: string, attributes: Attributes): void;
  close?(name: string): void;
  text?(value: string): void;
}

interface Relationship {
  type: string;
  target: string;
}

interface Package {
  names: Set<string>;
  sizeOf(name: string): number | undefined;
  read(name: string, limit: number): Promise<Buffer>;
}

export interface BulkSheetImages {
  cells: Map<string, string[]>;
  load(path: string): Promise<BulkParsedImage>;
}

const XML_LIMIT = 20 * 1024 * 1024;
const RICH_IMAGE_KEY = '_rvRel:LocalImageIdentifier';
const RICH_TYPE = 'XLRICHVALUE';
const DISPIMG = /DISPIMG\(\s*(?:"|&quot;)([^"&]+)/i;
const IMAGE_TYPES = [
  {
    contentType: 'image/jpeg',
    extension: 'jpg',
    match: (data: Buffer) =>
      data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff,
  },
  {
    contentType: 'image/png',
    extension: 'png',
    match: (data: Buffer) =>
      data
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  },
  {
    contentType: 'image/gif',
    extension: 'gif',
    match: (data: Buffer) => /^GIF8[79]a$/.test(data.toString('ascii', 0, 6)),
  },
  {
    contentType: 'image/webp',
    extension: 'webp',
    match: (data: Buffer) =>
      data.toString('ascii', 0, 4) === 'RIFF' &&
      data.toString('ascii', 8, 12) === 'WEBP',
  },
];

const invalidPackage = () =>
  new BadRequestException(
    'Tệp XLSX có phần ảnh hoặc dữ liệu ảnh không hợp lệ.',
  );

const local = (name: string) => name.slice(name.indexOf(':') + 1);

export const cellKey = (row: number, column: number) => `${row}:${column}`;

export function cellAddress(row: number, column: number): string {
  let letters = '';
  for (let value = column; value > 0; value = Math.floor((value - 1) / 26))
    letters = String.fromCharCode(65 + ((value - 1) % 26)) + letters;
  return `${letters}${row}`;
}

function cellOf(reference: string | undefined): string | null {
  const match = /^([A-Z]{1,3})(\d{1,7})$/.exec(reference ?? '');
  if (!match) return null;
  let column = 0;
  for (const letter of match[1])
    column = column * 26 + letter.charCodeAt(0) - 64;
  return cellKey(Number(match[2]), column);
}

function walkXml(source: Buffer, handlers: XmlHandlers) {
  const parser = new SaxesParser();
  parser.on('opentag', (tag) => {
    const attributes: Attributes = {};
    for (const [key, value] of Object.entries(tag.attributes))
      attributes[local(key)] = value;
    handlers.open?.(local(tag.name), attributes);
  });
  parser.on('closetag', (tag) => handlers.close?.(local(tag.name)));
  parser.on('text', (value) => handlers.text?.(value));
  try {
    parser.write(source.toString('utf8')).close();
  } catch {
    throw invalidPackage();
  }
}

function resolvePath(part: string, target: string): string {
  const segments = target.startsWith('/') ? [] : part.split('/').slice(0, -1);
  for (const segment of target.split('/')) {
    if (segment === '..') {
      if (!segments.length) throw invalidPackage();
      segments.pop();
    } else if (segment && segment !== '.') segments.push(segment);
  }
  return segments.join('/');
}

function openPackage(buffer: Buffer): Promise<Package> {
  return new Promise((resolve, reject) => {
    fromBuffer(
      buffer,
      { lazyEntries: true, validateEntrySizes: true },
      (error, zip) => {
        if (error || !zip) return reject(invalidPackage());
        const entries = new Map<string, Entry>();
        zip.on('error', () => reject(invalidPackage()));
        zip.on('entry', (entry: Entry) => {
          entries.set(entry.fileName, entry);
          zip.readEntry();
        });
        zip.on('end', () =>
          resolve({
            names: new Set(entries.keys()),
            sizeOf: (name) => entries.get(name)?.uncompressedSize,
            read: (name, limit) =>
              new Promise<Buffer>((done, fail) => {
                const entry = entries.get(name);
                if (!entry || entry.uncompressedSize > limit)
                  return fail(invalidPackage());
                zip.openReadStream(entry, (streamError, stream) => {
                  if (streamError || !stream) return fail(invalidPackage());
                  const chunks: Buffer[] = [];
                  let size = 0;
                  stream.on('data', (chunk: Buffer) => {
                    size += chunk.length;
                    if (size > limit) {
                      stream.destroy();
                      return fail(invalidPackage());
                    }
                    chunks.push(chunk);
                  });
                  stream.on('error', () => fail(invalidPackage()));
                  stream.on('end', () => done(Buffer.concat(chunks)));
                });
              }),
          }),
        );
        zip.readEntry();
      },
    );
  });
}

async function relationships(
  pack: Package,
  part: string,
): Promise<Map<string, Relationship>> {
  const slash = part.lastIndexOf('/');
  const path = `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`;
  const result = new Map<string, Relationship>();
  if (!pack.names.has(path)) return result;
  walkXml(await pack.read(path, XML_LIMIT), {
    open: (name, attributes) => {
      if (
        name === 'Relationship' &&
        attributes.Id &&
        attributes.Target &&
        attributes.TargetMode !== 'External'
      )
        result.set(attributes.Id, {
          type: attributes.Type ?? '',
          target: resolvePath(part, attributes.Target),
        });
    },
  });
  return result;
}

const partOfType = (
  rels: Map<string, Relationship>,
  suffix: string,
  fallback: string,
) =>
  [...rels.values()].find((rel) => rel.type.endsWith(suffix))?.target ??
  fallback;

async function readRichImages(
  pack: Package,
  workbook: Map<string, Relationship>,
  vms: Set<number>,
): Promise<Map<number, string>> {
  const result = new Map<number, string>();
  const metadataPath = partOfType(
    workbook,
    '/sheetMetadata',
    'xl/metadata.xml',
  );
  const valuePath = partOfType(
    workbook,
    '/rdRichValue',
    'xl/richData/rdrichvalue.xml',
  );
  const structurePath = partOfType(
    workbook,
    '/rdRichValueStructure',
    'xl/richData/rdrichvaluestructure.xml',
  );
  const relPath = partOfType(
    workbook,
    '/richValueRel',
    'xl/richData/richValueRel.xml',
  );
  if (
    ![metadataPath, valuePath, structurePath, relPath].every((path) =>
      pack.names.has(path),
    )
  )
    return result;
  const types: string[] = [];
  const futures = new Map<string, (number | undefined)[]>();
  const valueMetadata: { t: number; v: number }[][] = [];
  let context: 'future' | 'value' | null = null;
  let future: (number | undefined)[] = [];
  walkXml(await pack.read(metadataPath, XML_LIMIT), {
    open: (name, attributes) => {
      if (name === 'metadataType') types.push(attributes.name ?? '');
      else if (name === 'futureMetadata') {
        context = 'future';
        future = [];
        futures.set(attributes.name ?? '', future);
      } else if (name === 'valueMetadata') context = 'value';
      else if (name === 'bk') {
        if (context === 'future') future.push(undefined);
        else if (context === 'value') valueMetadata.push([]);
      } else if (name === 'rvb' && context === 'future')
        future[future.length - 1] = Number(attributes.i);
      else if (name === 'rc' && context === 'value')
        valueMetadata[valueMetadata.length - 1]?.push({
          t: Number(attributes.t),
          v: Number(attributes.v),
        });
    },
    close: (name) => {
      if (name === 'futureMetadata' || name === 'valueMetadata') context = null;
    },
  });
  const structures: { type: string; keys: string[] }[] = [];
  walkXml(await pack.read(structurePath, XML_LIMIT), {
    open: (name, attributes) => {
      if (name === 's') structures.push({ type: attributes.t ?? '', keys: [] });
      else if (name === 'k') structures.at(-1)?.keys.push(attributes.n ?? '');
    },
  });
  const values: { structure: number; items: string[] }[] = [];
  let reading = false;
  walkXml(await pack.read(valuePath, XML_LIMIT), {
    open: (name, attributes) => {
      if (name === 'rv')
        values.push({ structure: Number(attributes.s), items: [] });
      else if (name === 'v' && values.length) {
        reading = true;
        values.at(-1)!.items.push('');
      }
    },
    text: (value) => {
      if (reading) {
        const items = values.at(-1)!.items;
        items[items.length - 1] += value;
      }
    },
    close: (name) => {
      if (name === 'v') reading = false;
    },
  });
  const relIds: string[] = [];
  walkXml(await pack.read(relPath, XML_LIMIT), {
    open: (name, attributes) => {
      if (name === 'rel') relIds.push(attributes.id ?? '');
    },
  });
  const relTargets = await relationships(pack, relPath);
  const richType = types.indexOf(RICH_TYPE) + 1;
  for (const vm of vms) {
    const reference = valueMetadata[vm - 1]?.find(
      (item) => item.t === richType,
    );
    const index = reference && futures.get(RICH_TYPE)?.[reference.v];
    const value = index === undefined ? undefined : values[index];
    const structure = value && structures[value.structure];
    const keyIndex = structure?.keys.indexOf(RICH_IMAGE_KEY) ?? -1;
    if (
      !value ||
      !structure ||
      structure.type !== '_localImage' ||
      keyIndex < 0
    )
      continue;
    const target = relTargets.get(relIds[Number(value.items[keyIndex])] ?? '');
    if (target) result.set(vm, target.target);
  }
  return result;
}

async function readCellImages(
  pack: Package,
  workbook: Map<string, Relationship>,
): Promise<Map<string, string>> {
  const part = partOfType(workbook, '/cellImage', 'xl/cellimages.xml');
  const result = new Map<string, string>();
  if (!pack.names.has(part)) return result;
  const embeds = new Map<string, string>();
  let name = '';
  walkXml(await pack.read(part, XML_LIMIT), {
    open: (tag, attributes) => {
      if (tag === 'cNvPr') name = attributes.name ?? '';
      else if (tag === 'blip' && name && attributes.embed)
        embeds.set(name, attributes.embed);
    },
  });
  const rels = await relationships(pack, part);
  for (const [id, embed] of embeds) {
    const target = rels.get(embed);
    if (target) result.set(id, target.target);
  }
  return result;
}

interface Anchored {
  key: string;
  order: [number, number];
  path: string;
}

async function readAnchored(
  pack: Package,
  drawingPath: string,
): Promise<Anchored[]> {
  const rels = await relationships(pack, drawingPath);
  const found: Anchored[] = [];
  let anchor: {
    from: Record<string, number>;
    embeds: Set<string>;
  } | null = null;
  let area: 'from' | 'other' | null = null;
  let field = '';
  walkXml(await pack.read(drawingPath, XML_LIMIT), {
    open: (name, attributes) => {
      if (name === 'twoCellAnchor' || name === 'oneCellAnchor')
        anchor = { from: {}, embeds: new Set() };
      else if (!anchor) return;
      else if (name === 'from') area = 'from';
      else if (name === 'to') area = 'other';
      else if (area === 'from') field = name;
      else if (name === 'blip' && attributes.embed)
        anchor.embeds.add(attributes.embed);
    },
    text: (value) => {
      if (anchor && area === 'from' && field)
        anchor.from[field] = Number(value);
    },
    close: (name) => {
      field = '';
      if (name === 'from' || name === 'to') area = null;
      if (name !== 'twoCellAnchor' && name !== 'oneCellAnchor') return;
      const finished = anchor;
      anchor = null;
      if (
        !finished ||
        !Number.isInteger(finished.from.col) ||
        !Number.isInteger(finished.from.row)
      )
        return;
      for (const embed of finished.embeds) {
        const target = rels.get(embed);
        if (target)
          found.push({
            key: cellKey(finished.from.row + 1, finished.from.col + 1),
            order: [finished.from.colOff || 0, finished.from.rowOff || 0],
            path: target.target,
          });
      }
    },
  });
  return found;
}

const attribute = (tag: string, name: string) =>
  new RegExp(`(?:^|\\s)(?:\\w+:)?${name}="([^"]*)"`).exec(tag)?.[1];

function scanSheet(xml: string) {
  const rich = new Map<string, number>();
  const display = new Map<string, string>();
  for (const match of xml.matchAll(/<c\b[^>]*?\svm="(\d+)"[^>]*>/g)) {
    const cell = cellOf(attribute(match[0], 'r'));
    if (cell) rich.set(cell, Number(match[1]));
  }
  for (
    let at = xml.indexOf('DISPIMG');
    at >= 0;
    at = xml.indexOf('DISPIMG', at + 7)
  ) {
    const start = xml.lastIndexOf('<c ', at);
    const id = DISPIMG.exec(xml.slice(at, xml.indexOf('</f>', at)))?.[1];
    const cell =
      start >= 0
        ? cellOf(attribute(xml.slice(start, xml.indexOf('>', start)), 'r'))
        : null;
    if (cell && id) display.set(cell, id);
  }
  const drawing = /<drawing\b[^>]*>/.exec(xml)?.[0];
  return {
    rich,
    display,
    drawingRelId: drawing ? (attribute(drawing, 'id') ?? '') : '',
  };
}

export function describeBulkImage(data: Buffer) {
  const type = IMAGE_TYPES.find((candidate) => candidate.match(data));
  if (!type || !data.length || data.length > BULK_MAX_IMAGE_BYTES) return null;
  const dimensions = zaloImageDimensions(data, type.contentType);
  return {
    contentType: type.contentType,
    extension: type.extension,
    width: dimensions?.width ?? null,
    height: dimensions?.height ?? null,
  };
}

export async function readSheetImages(
  buffer: Buffer,
): Promise<BulkSheetImages> {
  const cells = new Map<string, string[]>();
  const empty: BulkSheetImages = {
    cells,
    load: () => Promise.reject(new BulkImageRejection('UNSUPPORTED_IMAGE')),
  };
  const pack = await openPackage(buffer);
  if (![...pack.names].some((name) => name.startsWith('xl/media/')))
    return empty;
  const workbookRels = await relationships(pack, 'xl/workbook.xml');
  let sheetRelId = '';
  walkXml(await pack.read('xl/workbook.xml', XML_LIMIT), {
    open: (name, attributes) => {
      if (name === 'sheet' && !sheetRelId) sheetRelId = attributes.id ?? '';
    },
  });
  const sheetPath =
    workbookRels.get(sheetRelId)?.target ?? 'xl/worksheets/sheet1.xml';
  if (!pack.names.has(sheetPath)) return empty;
  const { rich, display, drawingRelId } = scanSheet(
    (await pack.read(sheetPath, XML_LIMIT)).toString('utf8'),
  );
  const [richPaths, displayPaths, sheetRels] = await Promise.all([
    rich.size
      ? readRichImages(pack, workbookRels, new Set(rich.values()))
      : new Map<number, string>(),
    display.size
      ? readCellImages(pack, workbookRels)
      : new Map<string, string>(),
    relationships(pack, sheetPath),
  ]);
  const push = (key: string, path: string | undefined) => {
    if (!path) return;
    const list = cells.get(key);
    if (list) list.push(path);
    else cells.set(key, [path]);
  };
  for (const [key, vm] of rich) push(key, richPaths.get(vm));
  for (const [key, id] of display) push(key, displayPaths.get(id));
  const drawing = sheetRels.get(drawingRelId)?.target;
  if (drawing && pack.names.has(drawing)) {
    const anchored = await readAnchored(pack, drawing);
    anchored
      .map((item, index) => ({ item, index }))
      .sort(
        (a, b) =>
          a.item.order[0] - b.item.order[0] ||
          a.item.order[1] - b.item.order[1] ||
          a.index - b.index,
      )
      .forEach(({ item }) => push(item.key, item.path));
  }
  const loaded = new Map<string, Promise<BulkParsedImage>>();
  const read = async (path: string): Promise<BulkParsedImage> => {
    const size = pack.sizeOf(path);
    if (size === undefined) throw new BulkImageRejection('UNSUPPORTED_IMAGE');
    if (size > BULK_MAX_IMAGE_BYTES)
      throw new BulkImageRejection('IMAGE_TOO_LARGE');
    let data: Buffer;
    let described: ReturnType<typeof describeBulkImage>;
    try {
      data = await pack.read(path, BULK_MAX_IMAGE_BYTES);
      described = describeBulkImage(data);
    } catch {
      throw new BulkImageRejection('UNSUPPORTED_IMAGE');
    }
    if (!described) throw new BulkImageRejection('UNSUPPORTED_IMAGE');
    const sha256 = createHash('sha256').update(data).digest('hex');
    return {
      sha256,
      contentType: described.contentType,
      filename: `image-${sha256.slice(0, 12)}.${described.extension}`,
      size: data.length,
      width: described.width,
      height: described.height,
      data,
    };
  };
  return {
    cells,
    load: (path) => {
      let image = loaded.get(path);
      if (!image) {
        image = read(path);
        image.catch(() => undefined);
        loaded.set(path, image);
      }
      return image;
    },
  };
}
