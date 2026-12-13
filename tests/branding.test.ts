import { describe, it, expect } from "vitest";
import { db, newCompany, newMember } from "./helpers";
import { getBranding, getLogo, removeLogo, saveLogo, saveTheme } from "@/server/company";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4f00000000049454e44ae426082", "hex");

describe("themes and logo", () => {
  it("saves a theme and a logo per company, and rejects bad files", async () => {
    const d = await db();
    const a = await newCompany("Brand A");
    const b = await newCompany("Brand B");
    await saveTheme(d, a, "forest");
    await expect(saveTheme(d, a, "neon")).rejects.toThrow(/themes/);
    await saveLogo(d, a, PNG);
    await expect(saveLogo(d, a, Buffer.from("<svg onload=alert(1)></svg>"))).rejects.toThrow(/PNG/);
    await expect(saveLogo(d, a, Buffer.alloc(400_000, 1))).rejects.toThrow(/too big/);
    expect(await getBranding(d, a)).toMatchObject({ theme: "forest" });
    expect((await getBranding(d, a)).logoVersion).toMatch(/^[0-9a-f]{10}$/);
    expect((await getLogo(d, a))?.type).toBe("image/png");
    expect(await getLogo(d, b)).toBeNull();
    expect((await getBranding(d, b)).logoVersion).toBeNull();
    await expect(saveTheme(d, await newMember(a, "estimator"), "brick")).rejects.toThrow(/permission/);
    await removeLogo(d, a);
    expect(await getLogo(d, a)).toBeNull();
  });
});
