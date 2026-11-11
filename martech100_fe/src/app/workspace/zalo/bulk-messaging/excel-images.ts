import type { ZipArchive } from "./zip-reader";

export type SheetImages = {
  cells: Map<string, string[]>;
  placeholders: Set<string>;
};

export type CellPosition = { row: number; column: number };

const decodeEntities = (value: string) =>
  value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const attribute = (source: string, name: string) =>
  new RegExp(`(?:^|[\\s:])${name}="([^"]*)"`).exec(source)?.[1];

function resolvePath(directory: string, target: string) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = directory.split("/").filter(Boolean);
  for (const segment of target.split("/")) {
    if (segment === "..") parts.pop();
    else if (segment !== ".") parts.push(segment);
  }
  return parts.join("/");
}

async function relationships(zip: ZipArchive, part: string) {
  const slash = part.lastIndexOf("/");
  const directory = part.slice(0, slash + 1);
  const xml = await zip.text(`${directory}_rels/${part.slice(slash + 1)}.rels`);
  const targets = new Map<string, string>();
  for (const match of xml?.matchAll(/<Relationship\b[^>]*>/g) ?? []) {
    const id = attribute(match[0], "Id");
    const target = attribute(match[0], "Target");
    if (id && target && !/TargetMode="External"/.test(match[0]))
      targets.set(id, resolvePath(directory, target));
  }
  return targets;
}

export function parseCellRef(ref: string): CellPosition | null {
  const match = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!match) return null;
  let column = 0;
  for (const letter of match[1]) column = column * 26 + letter.charCodeAt(0) - 64;
  return { row: Number(match[2]), column: column - 1 };
}

export function cellRef(column: number, row: number) {
  let name = "";
  for (let value = column + 1; value > 0; value = Math.floor((value - 1) / 26))
    name = String.fromCharCode(65 + ((value - 1) % 26)) + name;
  return `${name}${row}`;
}

function add(map: Map<string, string[]>, ref: string, path: string) {
  const list = map.get(ref);
  if (list) list.push(path);
  else map.set(ref, [path]);
}

async function firstSheet(zip: ZipArchive) {
  const workbook = await zip.text("xl/workbook.xml");
  const tag = workbook ? /<sheet\b[^>]*>/.exec(workbook)?.[0] : undefined;
  const id = tag ? attribute(tag, "r:id") : undefined;
  const target = id ? (await relationships(zip, "xl/workbook.xml")).get(id) : undefined;
  return target ?? "xl/worksheets/sheet1.xml";
}

async function richValueImages(
  zip: ZipArchive,
  pictureCells: Array<{ ref: string; vm: number }>,
  cells: Map<string, string[]>,
) {
  const [metadata, values, structures, relIds] = await Promise.all([
    zip.text("xl/metadata.xml"),
    zip.text("xl/richData/rdrichvalue.xml"),
    zip.text("xl/richData/rdrichvaluestructure.xml"),
    zip.text("xl/richData/richValueRel.xml"),
  ]);
  if (!metadata || !values || !relIds) return;
  const valueBlocks = [
    ...(/<valueMetadata\b[\s\S]*?<\/valueMetadata>/.exec(metadata)?.[0] ?? "").matchAll(
      /<bk\b[\s\S]*?<\/bk>/g,
    ),
  ].map((match) => Number(attribute(/<rc\b[^>]*>/.exec(match[0])?.[0] ?? "", "v")));
  const futureBlocks = [
    ...(
      /<futureMetadata\b[^>]*name="XLRICHVALUE"[\s\S]*?<\/futureMetadata>/.exec(metadata)?.[0] ?? ""
    ).matchAll(/<bk\b[\s\S]*?<\/bk>/g),
  ].map((match) => Number(attribute(/<(?:\w+:)?rvb\b[^>]*>/.exec(match[0])?.[0] ?? "", "i")));
  const structureKeys = [
    ...(structures ?? "").matchAll(/<s\b([^>]*)>([\s\S]*?)<\/s>/g),
  ].map((match) => ({
    type: attribute(match[1], "t"),
    keys: [...match[2].matchAll(/<k\b[^>]*>/g)].map((key) => attribute(key[0], "n")),
  }));
  const richValues = [...values.matchAll(/<rv\b([^>]*)>([\s\S]*?)<\/rv>/g)].map((match) => ({
    structure: Number(attribute(match[1], "s") ?? 0),
    values: [...match[2].matchAll(/<v>([^<]*)<\/v>/g)].map((value) => value[1]),
  }));
  const relRefs = [...relIds.matchAll(/<rel\b[^>]*>/g)].map((match) => attribute(match[0], "r:id"));
  const relTargets = await relationships(zip, "xl/richData/richValueRel.xml");
  for (const { ref, vm } of pictureCells) {
    const future = valueBlocks[vm - 1];
    const richIndex = future === undefined ? undefined : futureBlocks[future];
    const rich = richIndex === undefined ? undefined : richValues[richIndex];
    if (!rich) continue;
    const structure = structureKeys[rich.structure];
    const position = structure
      ? structure.keys.indexOf("_rvRel:LocalImageIdentifier")
      : 0;
    const relIndex = Number(rich.values[position < 0 ? 0 : position]);
    const rId = relRefs[relIndex];
    const target = rId ? relTargets.get(rId) : undefined;
    if (target) add(cells, ref, target);
  }
}

async function wpsImages(
  zip: ZipArchive,
  formulaCells: Array<{ ref: string; name: string }>,
  cells: Map<string, string[]>,
) {
  const xml = await zip.text("xl/cellimages.xml");
  if (!xml) return;
  const targets = await relationships(zip, "xl/cellimages.xml");
  const byName = new Map<string, string>();
  for (const pic of xml.matchAll(/<(?:\w+:)?pic\b[\s\S]*?<\/(?:\w+:)?pic>/g)) {
    const name = attribute(/<(?:\w+:)?cNvPr\b[^>]*>/.exec(pic[0])?.[0] ?? "", "name");
    const embed = attribute(/<(?:\w+:)?blip\b[^>]*>/.exec(pic[0])?.[0] ?? "", "r:embed");
    const target = embed ? targets.get(embed) : undefined;
    if (name && target) byName.set(name, target);
  }
  for (const { ref, name } of formulaCells) {
    const target = byName.get(name);
    if (target) add(cells, ref, target);
  }
}

async function drawingImages(
  zip: ZipArchive,
  sheet: string,
  sheetXml: string,
  cells: Map<string, string[]>,
) {
  const drawingId = attribute(/<drawing\b[^>]*>/.exec(sheetXml)?.[0] ?? "", "r:id");
  const drawing = drawingId ? (await relationships(zip, sheet)).get(drawingId) : undefined;
  const xml = drawing ? await zip.text(drawing) : null;
  if (!drawing || !xml) return;
  const targets = await relationships(zip, drawing);
  const found = new Map<string, Array<{ x: number; y: number; path: string }>>();
  for (const anchor of xml.matchAll(
    /<(?:\w+:)?(?:one|two)CellAnchor\b[\s\S]*?<\/(?:\w+:)?(?:one|two)CellAnchor>/g,
  )) {
    const from = /<(?:\w+:)?from>([\s\S]*?)<\/(?:\w+:)?from>/.exec(anchor[0])?.[1];
    const embed = attribute(/<(?:\w+:)?blip\b[^>]*>/.exec(anchor[0])?.[0] ?? "", "r:embed");
    const path = embed ? targets.get(embed) : undefined;
    if (!from || !path) continue;
    const number = (tag: string) =>
      Number(new RegExp(`<(?:\\w+:)?${tag}>(\\d+)<`).exec(from)?.[1] ?? 0);
    const ref = cellRef(number("col"), number("row") + 1);
    const list = found.get(ref) ?? [];
    list.push({ x: number("colOff"), y: number("rowOff"), path });
    found.set(ref, list);
  }
  for (const [ref, list] of found)
    for (const { path } of list.sort((a, b) => a.x - b.x || a.y - b.y))
      add(cells, ref, path);
}

export async function readSheetImages(zip: ZipArchive): Promise<SheetImages> {
  const cells = new Map<string, string[]>();
  const placeholders = new Set<string>();
  const sheet = await firstSheet(zip);
  const sheetXml = await zip.text(sheet);
  if (!sheetXml) return { cells, placeholders };
  const pictureCells: Array<{ ref: string; vm: number }> = [];
  const formulaCells: Array<{ ref: string; name: string }> = [];
  for (const match of sheetXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const ref = attribute(match[1], "r");
    if (!ref) continue;
    const vm = Number(attribute(match[1], "vm") ?? 0);
    if (vm > 0) {
      pictureCells.push({ ref, vm });
      placeholders.add(ref);
    }
    const formula = match[2] ? /<f\b[^>]*>([^<]*)<\/f>/.exec(match[2])?.[1] : undefined;
    const name = formula
      ? /DISPIMG\(\s*"([^"]+)"/.exec(decodeEntities(formula))?.[1]
      : undefined;
    if (name) {
      formulaCells.push({ ref, name });
      placeholders.add(ref);
    }
  }
  await richValueImages(zip, pictureCells, cells);
  await wpsImages(zip, formulaCells, cells);
  await drawingImages(zip, sheet, sheetXml, cells);
  return { cells, placeholders };
}
