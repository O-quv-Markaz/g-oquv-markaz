import { describe, expect, it } from "vitest";
import { CSV_BOM, buildCsv, cellText, contentDisposition, csvCell, limitRows, scopeColumns, sheetName, toDate, type ExportCol } from "./export-core";

describe("CSV", () => {
  it("starts with a UTF-8 BOM and keeps Uzbek and Russian text intact", () => {
    const csv = buildCsv([{ name: "S", columns: [{ key: "n", header: "Ism" }, { key: "m", header: "Сумма" }], rows: [{ n: "Oʻquvchi Hamidov", m: "Привет" }] }]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("Oʻquvchi Hamidov"); expect(csv).toContain("Привет");
    expect(Buffer.from(csv).subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
  });
  it("escapes quotes, commas, semicolons and newlines", () => {
    expect(csvCell('He said "hi"')).toBe('"He said ""hi"""'); expect(csvCell("a,b")).toBe('"a,b"'); expect(csvCell("a;b")).toBe('"a;b"'); expect(csvCell("l1\nl2")).toBe('"l1\nl2"'); expect(csvCell("plain")).toBe("plain");
  });
  it("neutralises spreadsheet formulas in text but not negative numbers", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toContain("'="); expect(csvCell("+998901234567")).toBe("'+998901234567"); expect(csvCell("@cmd")).toBe("'@cmd"); expect(csvCell("-12.5")).toBe("-12.5");
  });
  it("numbers and dates are written as numbers and ISO dates (Tashkent), not formatted text", () => {
    expect(cellText(1234567, "money")).toBe("1234567"); expect(cellText(12.5, "percent")).toBe("12.5");
    expect(cellText(new Date("2026-12-31T20:00:00Z"), "date")).toBe("2027-01-01"); // 01:00 on 1 Jan in Tashkent
    expect(cellText(new Date("2026-12-31T20:30:00Z"), "datetime")).toBe("2027-01-01 01:30");
    expect(cellText(null)).toBe(""); expect(cellText(undefined)).toBe("");
  });
  it("multi-sheet reports get a title row per block", () => {
    const c: ExportCol[] = [{ key: "a", header: "A" }];
    expect(buildCsv([{ name: "One", columns: c, rows: [{ a: 1 }] }, { name: "Two", columns: c, rows: [{ a: 2 }] }])).toBe(`${CSV_BOM}One\r\nA\r\n1\r\n\r\nTwo\r\nA\r\n2\r\n`);
  });
});

describe("scoping and limits", () => {
  const cols: ExportCol[] = [{ key: "name", header: "Name" }, { key: "phone", header: "Phone", personal: "phone" }, { key: "guardian", header: "Guardian phone", personal: "phone" }];
  it("phone columns only for the admin; teachers never get phone numbers", () => {
    expect(scopeColumns(cols, { phones: true }).map((c) => c.key)).toEqual(["name", "phone", "guardian"]);
    expect(scopeColumns(cols, { phones: false }).map((c) => c.key)).toEqual(["name"]);
  });
  it("row limit", () => { expect(limitRows([1, 2, 3], 2)).toEqual({ rows: [1, 2], truncated: true }); expect(limitRows([1], 2).truncated).toBe(false); });
  it("sheet names: max 31 chars, no forbidden characters, unique", () => {
    const used = new Set<string>();
    expect(sheetName("A/B:C*D?[E]\\", used)).toBe("A B C D E"); expect(sheetName("x".repeat(40), used)).toHaveLength(31);
    expect(sheetName("A B C D E", used)).toBe("A B C D E 2"); expect(sheetName("", used)).toBe("Sheet");
  });
  it("toDate and Content-Disposition", () => {
    expect(toDate("2027-03-05")?.toISOString()).toBe("2027-03-05T00:00:00.000Z"); expect(toDate("2027-03")?.toISOString()).toBe("2027-03-01T00:00:00.000Z"); expect(toDate("nope")).toBeNull();
    expect(contentDisposition("Davomat – 2027.xlsx")).toContain("filename*=UTF-8''Davomat%20%E2%80%93%202027.xlsx");
  });
});
