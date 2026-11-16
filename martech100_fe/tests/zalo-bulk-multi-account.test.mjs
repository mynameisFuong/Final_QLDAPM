import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import zlib from "node:zlib";
import ts from "typescript";

const require = createRequire(import.meta.url);
const base = "../src/app/workspace/zalo/bulk-messaging/";
globalThis.__xlsx = require("xlsx");

const graphCache = new Map();
async function loadGraph(file) {
  if (graphCache.has(file)) return graphCache.get(file);
  const source = await readFile(new URL(base + file, import.meta.url), "utf8");
  let { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  outputText = outputText.replaceAll('await import("xlsx")', "globalThis.__xlsx");
  for (const match of [...outputText.matchAll(/from "\.\/([\w-]+)"/g)]) {
    const dependency = await loadGraph(`${match[1]}.ts`);
    outputText = outputText.replace(match[0], `from "${dependency}"`);
  }
  const url = `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`;
  graphCache.set(file, url);
  return url;
}
const load = async (file) => import(await loadGraph(file));

const plan = await load("excel-plan.ts");
const core = await load("excel-core.ts");
const phones = await load("bulk-phone.ts");
const zipReader = await load("zip-reader.ts");
const images = await load("excel-images.ts");

const PNG_ONE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const PNG_TWO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==", "base64");
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');

function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const packed = zlib.deflateRawSync(data);
    const label = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(zlib.crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(label.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(zlib.crc32(data), 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(label.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, label, packed);
    centrals.push(central, label);
    offset += 30 + label.length + packed.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
const RELS = (items, type = "x") => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([id, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`).join("")}</Relationships>`;
const text = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
const sheetXml = (rows, extra = "") => `<?xml version="1.0"?><worksheet ${NS}><sheetData>${rows.map(([n, cells]) => `<row r="${n}">${cells}</row>`).join("")}</sheetData>${extra}</worksheet>`;
const base_files = (sheet, more = {}) => ({
  "[Content_Types].xml": '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  "_rels/.rels": RELS([["rId1", "xl/workbook.xml"]], `${REL}officeDocument`),
  "xl/workbook.xml": `<?xml version="1.0"?><workbook ${NS}><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": RELS([["rId1", "worksheets/sheet1.xml"]], `${REL}worksheet`),
  "xl/worksheets/sheet1.xml": sheet,
  ...more,
});
const header = `${text("A1", "SĐT")}${text("B1", "Tin nhắn 1")}${text("C1", "Tin nhắn 2")}`;
const toBuffer = (buffer) => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);

const richFiles = () =>
  base_files(
    sheetXml([
      [1, header],
      [2, `${text("A2", "0912345678")}${text("B2", "Xin chào")}<c r="C2" t="e" vm="1"><v>#VALUE!</v></c>`],
      [3, `${text("A3", "0987654321")}<c r="B3" t="e" vm="2"><v>#VALUE!</v></c>${text("C3", "Tạm biệt")}`],
    ]),
    {
      "xl/metadata.xml": '<metadata><metadataTypes count="1"><metadataType name="XLRICHVALUE"/></metadataTypes><futureMetadata name="XLRICHVALUE" count="2"><bk><extLst><ext uri="x"><xlrd:rvb i="0"/></ext></extLst></bk><bk><extLst><ext uri="x"><xlrd:rvb i="1"/></ext></extLst></bk></futureMetadata><valueMetadata count="2"><bk><rc t="1" v="0"/></bk><bk><rc t="1" v="1"/></bk></valueMetadata></metadata>',
      "xl/richData/rdrichvalue.xml": '<rvData><rv s="0"><v>0</v><v>5</v></rv><rv s="0"><v>1</v><v>5</v></rv></rvData>',
      "xl/richData/rdrichvaluestructure.xml": '<rvStructures><s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s></rvStructures>',
      "xl/richData/richValueRel.xml": '<richValueRels><rel r:id="rId1"/><rel r:id="rId2"/></richValueRels>',
      "xl/richData/_rels/richValueRel.xml.rels": RELS([["rId1", "../media/image1.png"], ["rId2", "../media/image2.png"]]),
      "xl/media/image1.png": PNG_ONE,
      "xl/media/image2.png": PNG_TWO,
    },
  );

const wpsFiles = () =>
  base_files(
    sheetXml([
      [1, header],
      [2, `${text("A2", "0912345678")}${text("B2", "Chào bạn")}<c r="C2" t="str"><f>_xlfn.DISPIMG(&quot;ID_AAA&quot;,1)</f><v>#NAME?</v></c>`],
    ]),
    {
      "xl/cellimages.xml": '<etc:cellImages><etc:cellImage><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="ID_AAA"/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/></xdr:blipFill></xdr:pic></etc:cellImage></etc:cellImages>',
      "xl/_rels/cellimages.xml.rels": RELS([["rId1", "media/image1.png"]]),
      "xl/media/image1.png": PNG_ONE,
    },
  );

const anchor = (col, row, colOff, embed) => `<xdr:twoCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>${colOff}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${col + 1}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row + 1}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:pic><xdr:blipFill><a:blip r:embed="${embed}"/></xdr:blipFill></xdr:pic></xdr:twoCellAnchor>`;
const drawingFiles = (second = PNG_TWO) =>
  base_files(
    sheetXml(
      [
        [1, header],
        [2, `${text("A2", "0912345678")}${text("B2", "Mở đầu")}${text("C2", "Kết thúc")}`],
        [3, `${text("A3", "0912345678")}${text("B3", "Trùng")}`],
      ],
      '<drawing r:id="rId1"/>',
    ),
    {
      "xl/worksheets/_rels/sheet1.xml.rels": RELS([["rId1", "../drawings/drawing1.xml"]]),
      "xl/drawings/drawing1.xml": `<xdr:wsDr>${anchor(1, 1, 5000, "rId2")}${anchor(1, 1, 0, "rId1")}${anchor(1, 2, 0, "rId3")}</xdr:wsDr>`,
      "xl/drawings/_rels/drawing1.xml.rels": RELS([["rId1", "../media/image1.png"], ["rId2", "../media/image2.png"], ["rId3", "../media/image3.svg"]]),
      "xl/media/image1.png": PNG_ONE,
      "xl/media/image2.png": second,
      "xl/media/image3.svg": SVG,
    },
  );

async function planOf(files) {
  return plan.planFromSheet(await core.readSheet(toBuffer(zip(files))));
}
const shape = (row) => row.parts.map((part) => (part.kind === "text" ? `T:${part.text}` : `I:${part.imageId}`));

test("the zip reader lists, reads stored and deflated parts and rejects junk", async () => {
  const archive = zipReader.openZip(toBuffer(zip({ "a.txt": "xin chào", "dir/b.bin": Buffer.alloc(5000, 7) })));
  assert.deepEqual(archive.names, ["a.txt", "dir/b.bin"]);
  assert.equal(await archive.text("a.txt"), "xin chào");
  assert.equal((await archive.bytes("dir/b.bin")).length, 5000);
  assert.equal(await archive.text("missing"), null);
  assert.throws(() => zipReader.openZip(Buffer.from("not a zip at all, really not").buffer.slice(0)), /XLSX/);
});

test("cell references convert both ways", () => {
  assert.deepEqual(images.parseCellRef("C7"), { row: 7, column: 2 });
  assert.deepEqual(images.parseCellRef("AA10"), { row: 10, column: 26 });
  assert.equal(images.cellRef(2, 7), "C7");
  assert.equal(images.cellRef(26, 10), "AA10");
  assert.equal(images.parseCellRef("nope"), null);
});

test("pictures placed in cells are mapped to their own customer and message column", async () => {
  const result = await planOf(richFiles());
  assert.deepEqual(result.rows.map((row) => row.rowNumber), [2, 3]);
  assert.deepEqual(result.rows[0].parts.map((part) => [part.column, part.kind]), [[1, "text"], [2, "image"]]);
  assert.deepEqual(result.rows[1].parts.map((part) => [part.column, part.kind]), [[1, "image"], [2, "text"]]);
  assert.equal(result.rows[0].parts[0].text, "Xin chào");
  assert.equal(result.rows[1].parts[1].text, "Tạm biệt");
  assert.notEqual(result.rows[0].parts[1].imageId, result.rows[1].parts[0].imageId);
  assert.equal(result.imageMessages, 2);
  assert.equal(result.uniqueImages, 2);
  assert.equal(result.textMessages, 2);
  assert.equal(result.problem, null);
  assert.equal(plan.describePlanProblem(result), null);
  const asset = result.images[result.rows[0].parts[1].imageId];
  assert.equal(asset.mime, "image/png");
  assert.deepEqual(Buffer.from(asset.bytes), PNG_ONE);
});

test("WPS cell-image formulas become pictures, not text", async () => {
  const result = await planOf(wpsFiles());
  assert.deepEqual(result.rows[0].parts.map((part) => [part.column, part.kind]), [[1, "text"], [2, "image"]]);
  assert.equal(result.rows[0].parts.some((part) => part.kind === "text" && /NAME|DISPIMG/.test(part.text)), false);
  assert.equal(result.imageMessages, 1);
});

test("floating pictures follow their cell, text first and left-to-right inside it", async () => {
  const result = await planOf(drawingFiles());
  assert.equal(result.rows.length, 1);
  assert.equal(result.duplicates, 1);
  const row = result.rows[0];
  assert.deepEqual(row.parts.map((part) => `${part.column}:${part.kind}`), ["1:text", "1:image", "1:image", "2:text"]);
  assert.equal(result.images[row.parts[1].imageId].bytes.byteLength, PNG_ONE.length);
  assert.equal(result.images[row.parts[2].imageId].bytes.byteLength, PNG_TWO.length);
  assert.equal(result.problem, null);
  assert.equal(result.contentProblem, null);
});

test("an unsupported picture in a sent cell is named; one in a skipped duplicate row is ignored", async () => {
  const unsupported = drawingFiles();
  unsupported["xl/worksheets/sheet1.xml"] = sheetXml(
    [
      [1, header],
      [2, `${text("A2", "0912345678")}${text("B2", "Có ảnh")}`],
    ],
    '<drawing r:id="rId1"/>',
  );
  unsupported["xl/drawings/drawing1.xml"] = `<xdr:wsDr>${anchor(1, 1, 0, "rId3")}</xdr:wsDr>`;
  const bad = await planOf(unsupported);
  assert.match(plan.describePlanProblem(bad), /ô B2 không được hỗ trợ/);
  const ignored = await planOf(drawingFiles());
  assert.equal(plan.describePlanProblem(ignored), null);
});

test("the same picture used by many customers is one distinct image", async () => {
  const files = richFiles();
  files["xl/richData/_rels/richValueRel.xml.rels"] = RELS([["rId1", "../media/image1.png"], ["rId2", "../media/image1.png"]]);
  const result = await planOf(files);
  assert.equal(result.imageMessages, 2);
  assert.equal(result.uniqueImages, 1);
  assert.equal(result.rows[0].parts[1].imageId, result.rows[1].parts[0].imageId);
});

test("plain text workbooks still read with no images", async () => {
  const XLSX = globalThis.__xlsx;
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["SĐT", "Tin nhắn 1"], [912345678, "A"], ["0987654321", ""]]), "S");
  const buffer = XLSX.write(book, { type: "buffer", bookType: "xlsx" });
  const result = plan.planFromSheet(await core.readSheet(toBuffer(buffer)));
  assert.equal(result.rows.length, 2);
  assert.equal(result.imageMessages, 0);
  assert.deepEqual(shape(result.rows[0]), ["T:A"]);
  assert.deepEqual(result.rows[1].parts, []);
});

test("Vietnamese mobile numbers normalise like the backend and reject the rest", () => {
  for (const value of ["0912345678", "+84912345678", "84912345678", "091 234-5678", "(091) 2345678"])
    assert.equal(phones.normalizePhone(value), "+84912345678", value);
  for (const value of ["", "0212345678", "12345", "+1912345678", "abc", "091234567"])
    assert.equal(phones.normalizePhone(value), null, value);
  assert.equal(phones.phoneCellText(912345678), "0912345678");
  assert.equal(phones.phoneCellText(null), "");
});

const sheet = (rows, headers = ["SĐT", "Tên", "Tin nhắn 1", "Tin nhắn 2"], worksheets = 1) => ({
  worksheets,
  headers,
  rows: rows.map((cells, index) => ({ rowNumber: index + 2, cells })),
  images: {},
  cellImages: {},
});

test("duplicates are merged and bad phone numbers are skipped like the backend does", () => {
  const result = plan.planFromSheet(
    sheet([
      ["0912345678", "A", "Xin chào", ""],
      ["+84 912 345 678", "A lặp", "Trùng", ""],
      ["0987654321", "B", "", "Tạm biệt"],
      ["12345", "Sai", "x", ""],
      [null, "Trống", "", ""],
      ["0971111222", "C", "", ""],
    ]),
  );
  assert.deepEqual(result.rows.map((row) => [row.rowNumber, row.phone]), [[2, "+84912345678"], [4, "+84987654321"], [7, "+84971111222"]]);
  assert.equal(result.duplicates, 1);
  assert.deepEqual(result.duplicateRows, [3]);
  assert.deepEqual(result.invalid, [{ rowNumber: 5, value: "12345" }]);
  assert.equal(plan.describePlanProblem(result), null);
});

test("a sheet without a phone column, messages or customers is rejected up front", () => {
  const problem = (data) => plan.describePlanProblem(plan.planFromSheet(data));
  assert.match(problem(sheet([["0912345678"]], ["Điện thoại", "Tin nhắn 1"])), /SĐT/);
  assert.match(problem(sheet([["0912345678"]], ["SĐT", "Tên"])), /Tin nhắn 1/);
  assert.match(problem(sheet([], ["SĐT", "Tin nhắn 1"])), /không có dòng khách/);
  assert.match(problem(sheet([["12345", "", "x", ""]])), /không có dòng khách/);
});

test("limits mirror the backend: customers, text length", () => {
  const many = Array.from({ length: 5001 }, (_, index) => [`09${String(10000000 + index)}`, "", "x", ""]);
  assert.match(plan.describePlanProblem(plan.planFromSheet(sheet(many))), /Tối đa 5\.000 khách/);
  const long = plan.planFromSheet(sheet([["0912345678", "", "x".repeat(4001), ""]]));
  assert.match(plan.describePlanProblem(long), /Tin nhắn 1 dòng 2 vượt/);
});

test("customers are dealt across nicks like the backend: sizes differ by at most one", () => {
  assert.deepEqual(plan.allocationSizes(10, 3), [4, 3, 3]);
  assert.deepEqual(plan.allocationSizes(2, 3), [1, 1, 0]);
  assert.deepEqual(plan.allocationSizes(5000, 1), [5000]);
  assert.deepEqual(plan.allocationSizes(7, 0), []);
  for (const parts of [1, 2, 3, 7, 12]) {
    const sizes = plan.allocationSizes(4999, parts);
    assert.equal(sizes.reduce((sum, value) => sum + value, 0), 4999);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
  }
});

test("a 5000-customer sheet with text is read and planned quickly", async () => {
  const XLSX = globalThis.__xlsx;
  const table = [["SĐT", "Tin nhắn 1", "Tin nhắn 2"]];
  for (let index = 0; index < 5000; index++)
    table.push([`09${String(10000000 + index)}`, `Xin chào ${index}`, index % 3 ? "Tin hai" : ""]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(table), "S");
  const buffer = XLSX.write(book, { type: "buffer", bookType: "xlsx" });
  const start = performance.now();
  const result = plan.planFromSheet(await core.readSheet(toBuffer(buffer)));
  const elapsed = performance.now() - start;
  assert.equal(result.rows.length, 5000);
  assert.equal(result.textMessages, 5000 + 3333);
  assert.ok(elapsed < 5000, `${elapsed}ms`);
});
