import { describe, expect, it } from "vitest";
import { tokenFromQrText } from "@/lib/qr-parse";

const TOKEN = "s3.AbCdEfGhIjKlMnOpQrStUv";

describe("in-app scanner: what counts as the center's QR", () => {
  it("accepts the center link with or without a locale", () => {
    expect(tokenFromQrText(`https://ziyora.uz/en/attend?k=${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromQrText(`https://ziyora.uz/uz/attend?k=${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromQrText(`http://192.168.1.5:3000/ru/attend/?k=${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromQrText(`https://ziyora.uz/attend?k=${TOKEN}`)).toBe(TOKEN);
  });
  it("accepts rotating tokens", () => {
    expect(tokenFromQrText("https://x.uz/en/attend?k=r58123456.AbCdEfGhIjKlMnOpQrStUv")).toBe("r58123456.AbCdEfGhIjKlMnOpQrStUv");
  });
  it("rejects every other QR code", () => {
    for (const t of ["", "hello", "https://example.com", "WIFI:S:cafe;T:WPA;P:secret;;", "https://ziyora.uz/en/login?k=" + TOKEN,
      "https://ziyora.uz/en/attend", "https://ziyora.uz/en/attend?k=short", "https://ziyora.uz/en/attend?k=x3.AbCdEfGhIjKlMnOpQrStUv",
      "https://ziyora.uz/en/attendance?k=" + TOKEN, "https://ziyora.uz/en/admin/attend?k=" + TOKEN, "javascript:alert(1)"]) {
      expect(tokenFromQrText(t), t).toBeNull();
    }
  });
  it("only ever returns the token, never a URL (no open redirect)", () => {
    const out = tokenFromQrText(`https://evil.example/en/attend?k=${TOKEN}&next=https://evil.example`);
    expect(out).toBe(TOKEN);
    expect(out).not.toMatch(/evil|http/);
  });
});
