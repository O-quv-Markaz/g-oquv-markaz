import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { COLS, REQUIRED_COLS, cellText, mapHeaders, normHeader, parseCsv, parseDob, parseFee, parseGender, parseRelation, sniff, summarize, validateRows, type ImportContext, type RawRow } from "./import-core";

const NOW = new Date("2026-12-30T10:00:00Z");
const ctx = (over: Partial<ImportContext> = {}): ImportContext => ({
  now: NOW,
  groups: [
    { id: "g1", name: "Beginners A1", status: "ACTIVE", capacity: 2, active: 1, monthlyFee: 400000 },
    { id: "g2", name: "Old group", status: "ARCHIVED", capacity: 10, active: 0, monthlyFee: 0 },
    { id: "g3", name: "Twin", status: "ACTIVE", capacity: 10, active: 0, monthlyFee: 0 }, { id: "g4", name: "twin", status: "ACTIVE", capacity: 10, active: 0, monthlyFee: 0 },
  ],
  phones: new Map([["+998901000001", "STUDENT"], ["+998901000002", "TEACHER"], ["+998911000003", "PARENT"]]), ...over,
});
const row = (rowNo: number, cells: RawRow["cells"]): RawRow => ({ rowNo, cells: { firstName: "Aziza", lastName: "Karimova", phone: "90 123 45 67", ...cells } });
const run = (rows: RawRow[], c = ctx()) => validateRows(rows, c);

describe("headers", () => {
  it("are recognised in any order, with apostrophes, stars and case ignored; unknown ones are only reported", () => {
    const m = mapHeaders(["Izoh", "Telefon raqami*", "Oʻquvchi familiyasi*", "OʻQUVCHI ISMI*", "Weird column", "Guruh nomi"]);
    expect(m.index).toEqual({ note: 0, phone: 1, lastName: 2, firstName: 3, group: 5 });
    expect(m.unknown).toEqual(["Weird column"]);
    expect(m.missing).toEqual([]);
  });
  it("reports missing required columns", () => { expect(mapHeaders(["Guruh nomi", "Ismi"]).missing).toEqual(["lastName", "phone"]); });
  it("the template headers of every language map back to every column", () => {
    for (const l of ["uz", "ru", "en"]) {
      const file = JSON.parse(fs.readFileSync(`messages/${l}.json`, "utf8")).imp.file;
      const m = mapHeaders(COLS.map((c) => file.col[c] + (REQUIRED_COLS.includes(c as never) ? "*" : "")));
      expect(Object.keys(m.index).length, l).toBe(COLS.length);
      expect(m.unknown, l).toEqual([]);
    }
  });
  it("normalisation", () => { expect(normHeader("Tugʻilgan sanasi")).toBe("tugilgansanasi"); expect(normHeader(" Ota-ona ismi ")).toBe("otaonaismi"); });
});

describe("values", () => {
  it("phones: all common spellings become +998XXXXXXXXX, junk is refused", () => {
    const rows = [row(2, { phone: "+998 90 123 45 67" }), row(3, { phone: "901234568" }), row(4, { phone: 998901234569 }), row(5, { phone: "0 90 123-45-70" }), row(6, { phone: "12345" }), row(7, { phone: "" })];
    const { results } = run(rows);
    expect(results.map((r) => r.phone)).toEqual(["+998901234567", "+998901234568", "+998901234569", "+998901234570", "", ""]);
    expect(results[4]!.errors).toContain("phoneInvalid"); expect(results[5]!.errors).toContain("phoneRequired");
  });
  it("dates: text formats, Date cells and Excel serials; implausible ones are invalid", () => {
    expect(parseDob("14.05.2012", NOW)).toBe("2012-05-14");
    expect(parseDob("2012-05-14", NOW)).toBe("2012-05-14");
    expect(parseDob("14/05/2012", NOW)).toBe("2012-05-14");
    expect(parseDob(new Date(Date.UTC(2012, 4, 14)), NOW)).toBe("2012-05-14");
    expect(parseDob(41043, NOW)).toBe("2012-05-14");
    expect(parseDob("", NOW)).toBeNull();
    for (const bad of ["31.02.2012", "abc", "2026-01-01", "01.01.1800"]) expect(parseDob(bad, NOW), bad).toBe("invalid");
  });
  it("gender, relation and fee", () => {
    expect(parseGender("Qiz")).toBe("FEMALE"); expect(parseGender("Oʻgʻil")).toBe("MALE"); expect(parseGender("Женский")).toBe("FEMALE"); expect(parseGender("")).toBeNull(); expect(parseGender("x")).toBe("invalid");
    expect(parseRelation("Ota")).toBe("FATHER"); expect(parseRelation("Мать")).toBe("MOTHER"); expect(parseRelation("")).toBe("GUARDIAN"); expect(parseRelation("amaki?")).toBe("invalid");
    expect(parseFee(450000)).toBe(450000); expect(parseFee("450 000")).toBe(450000); expect(parseFee("450,000")).toBe(450000); expect(parseFee("450 000 soʻm")).toBe(450000); expect(parseFee("")).toBeNull();
    for (const bad of ["abc", "-5", "12.5", 1.5, 999999999999]) expect(parseFee(bad as never), String(bad)).toBe("invalid");
  });
  it("cells: formulas give their stored result and are never evaluated; control characters are dropped", () => {
    expect(cellText({ formula: "1+1", result: 2 })).toBe("2");
    expect(cellText({ formula: "HYPERLINK(\"x\")" })).toBe("");
    expect(cellText({ richText: [{ text: "Ab" }, { text: "c" }] })).toBe("Abc");
    expect(cellText("a\u0000b\u0007c")).toBe("abc");
  });
  it("csv: delimiter detection, quotes, BOM, CRLF", () => {
    expect(parseCsv("\uFEFFa;b;c\r\n1;\"x;y\";3\r\n")).toEqual([["a", "b", "c"], ["1", "x;y", "3"]]);
    expect(parseCsv("a,b\n\"he said \"\"hi\"\"\",2")).toEqual([["a", "b"], ['he said "hi"', "2"]]);
  });
  it("file content decides the type, not the name", () => {
    expect(sniff(new Uint8Array([0x50, 0x4b, 3, 4, 0]))).toBe("xlsx");
    expect(sniff(new TextEncoder().encode("a,b\n1,2"))).toBe("csv");
    expect(sniff(new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]))).toBe("other"); // an .exe
    expect(sniff(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))).toBe("other"); // old .xls
    expect(sniff(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))).toBe("other"); // not UTF-8
  });
});

describe("row validation", () => {
  it("a good row is ready", () => {
    const { results } = run([row(2, { dob: "14.05.2012", gender: "Qiz", group: "beginners a1", fee: "450 000" })]);
    expect(results[0]).toMatchObject({ status: "READY", errors: [], name: "Aziza Karimova", phone: "+998901234567" });
    expect(results[0]!.data).toMatchObject({ groupId: "g1", gender: "FEMALE", dob: "2012-05-14", fee: 450000, groupFee: 400000 });
  });
  it("required fields, unknown / archived / ambiguous groups, bad values are errors with reasons", () => {
    const r = run([row(2, { firstName: "" }), row(3, { phone: "90 123 45 68", group: "Nope" }), row(4, { phone: "90 123 45 69", group: "Old group" }), row(5, { phone: "90 123 45 70", group: "Twin" }), row(6, { phone: "90 123 45 71", gender: "?" , dob: "x", fee: "-1" })]).results;
    expect(r[0]!.errors).toEqual(["firstNameRequired"]);
    expect(r[1]!.errors).toEqual(["groupNotFound"]); expect(r[2]!.errors).toEqual(["groupArchived"]); expect(r[3]!.errors).toEqual(["groupAmbiguous"]);
    expect(r[4]!.errors.sort()).toEqual(["dobInvalid", "feeInvalid", "genderInvalid"]);
    expect(r.every((x) => x.status === "ERROR" && x.data === null)).toBe(true);
  });
  it("duplicates: repeated phone in the file and a student already in the database are marked separately; another role's phone is an error", () => {
    const r = run([row(2, { phone: "90 123 45 80" }), row(3, { phone: "+998901234580" }), row(4, { phone: "90 100 00 01" }), row(5, { phone: "90 100 00 02" })]).results;
    expect(r.map((x) => x.status)).toEqual(["READY", "DUPLICATE", "DUPLICATE", "ERROR"]);
    expect(r[1]!.errors).toEqual(["inFile"]); expect(r[2]!.errors).toEqual(["existsStudent"]); expect(r[3]!.errors).toEqual(["phoneTaken"]);
  });
  it("an error row never blocks the others", () => {
    const { results } = run([row(2, { firstName: "" }), row(3, { phone: "90 123 45 90" })]);
    expect(summarize(results)).toMatchObject({ total: 2, ready: 1, errors: 1, duplicates: 0 });
  });
  it("parents: existing parent account is reused, a new one needs a name, other roles and the student's own phone are refused", () => {
    const r = run([
      row(2, { phone: "90 123 45 81", parentPhone: "91 100 00 03", relation: "Ona" }),
      row(3, { phone: "90 123 45 82", parentPhone: "93 222 33 44" }),
      row(4, { phone: "90 123 45 83", parentPhone: "93 222 33 44", parentName: "Akbar", relation: "Ota" }),
      row(5, { phone: "90 123 45 84", parentPhone: "90 100 00 02", parentName: "X" }),
      row(6, { phone: "90 123 45 85", parentPhone: "90 123 45 85", parentName: "X" }),
      row(7, { phone: "90 123 45 86", parentName: "Only name" }),
      row(8, { phone: "90 123 45 87", parentPhone: "90 123 45 81", parentName: "X" }),
    ]).results;
    expect(r[0]!.data!.parent).toEqual({ name: "", phone: "+998911000003", relation: "MOTHER", exists: true });
    // a bad parent phone never stops the student: the row stays READY, the parent is simply not linked, and the row says why
    expect(r[1]).toMatchObject({ status: "READY", errors: [], warnings: ["parentNameRequired"] }); expect(r[1]!.data!.parent).toBeNull();
    expect(r[2]!.data!.parent).toMatchObject({ phone: "+998932223344", relation: "FATHER", exists: false });
    expect(r[3]).toMatchObject({ status: "READY", warnings: ["parentPhoneNotParent"] }); expect(r[3]!.data!.parent).toBeNull();
    expect(r[4]).toMatchObject({ status: "READY", warnings: ["parentSamePhone"] });
    expect(r[5]).toMatchObject({ status: "READY", warnings: ["parentNoPhone"] });
    expect(r[6]).toMatchObject({ status: "READY", warnings: ["parentPhoneNotParent"] }); // that number is a student of this same file
  });
  it("a fee without a group is a warning; a note without a group is kept (it goes to the student's profile)", () => {
    const r = run([row(2, { fee: "300000", note: "hi" })]).results[0]!;
    expect(r.status).toBe("READY"); expect(r.warnings).toEqual(["feeNoGroup"]); expect(r.data!.note).toBe("hi");
  });
  it("a malformed parent phone is a warning, not an error", () => {
    const r = run([row(2, { parentPhone: "123", parentName: "X" })]).results[0]!;
    expect(r).toMatchObject({ status: "READY", errors: [], warnings: ["parentPhoneInvalid"] }); expect(r.data!.parent).toBeNull();
  });
  it("capacity: rows beyond the free places get a warning, nothing is stopped", () => {
    const rows = [0, 1, 2].map((i) => row(2 + i, { phone: `90 123 46 0${i}`, group: "Beginners A1" }));
    const { results, overCapacity } = run(rows); // capacity 2, 1 already active: one place free
    expect(results.map((r) => r.status)).toEqual(["READY", "READY", "READY"]);
    expect(results.map((r) => r.warnings.includes("overCapacity"))).toEqual([false, true, true]);
    expect(overCapacity).toEqual([{ groupId: "g1", name: "Beginners A1", capacity: 2, active: 1, adding: 3 }]);
  });
});
