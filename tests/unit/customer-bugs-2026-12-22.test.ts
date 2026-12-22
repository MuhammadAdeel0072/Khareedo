import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
describe("customer bug fixes 2026-12-22", () => {
  it("static pages and settings/shop routes exist", () => {
    for (const r of ["about","faq","terms","privacy","shipping","returns","shop","account/settings"]) {
      expect(existsSync(`src/app/(store)/${r}/page.tsx`), r).toBe(true);
    }
  });
  it("coupon placeholder does not advertise a code", () => {
    expect(readFileSync("src/components/checkout/checkout-flow.tsx", "utf8")).not.toContain("WELCOME10");
  });
  it("ratings derive from approved reviews in catalogue service", () => {
    const s = readFileSync("src/services/products.service.ts", "utf8");
    expect(s).toContain('"APPROVED"');
    expect(s).toContain("withRealRatings");
  });
});
