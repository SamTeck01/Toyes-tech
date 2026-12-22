import { describe, expect, it } from "vitest";
import { closest, matchProduct, readReceipt } from "@/lib/receiptText";

const list = ["Type C cord", "iPhone cord", "Fast charger 20W", "Power bank 20000mah", "Power bank 30000mah", "Flash 32GB", "Flash 64GB", "iPhone 13", "Wired earphone", "Phone battery"].map((name) => ({ id: name, name }));
const read = (text: string, photo = true) => readReceipt(text.trim().split("\n").map((t) => ({ text: t, sure: true })), list, photo);
const brief = (r: ReturnType<typeof read>) => r.lines.map((l) => [l.name, l.qty, l.cost]);

describe("supplier receipts", () => {
  it("reads a printed invoice and leaves out everything that isn't goods", () => {
    const r = read(`
DEMO GADGETS LTD
12 Market Road, Shop 14
Tel: 0803 000 1111
INVOICE NO: INV-0042
Date: 21/12/2026
S/N Description Qty Rate Amount
1 Type C cord 10 800.00 8,000.00
2 Fast charger 20W 5 3,500 17,500
3 Power bank 20000 mah 4 12,000 48,000
4 iPhone 13 2 450,000 900,000
Sub Total 973,500
Discount 3,500
TOTAL N970,000`);
    expect(brief(r)).toEqual([["Type C cord", 10, 800], ["Fast charger 20W", 5, 3500], ["Power bank 20000mah", 4, 12000], ["iPhone 13", 2, 450000]]);
    expect(r).toMatchObject({ supplier: "DEMO GADGETS LTD", receiptNo: "INV-0042", total: 970000 });
    expect(r.lines.every((l) => l.productId && !l.unsure && !l.guess)).toBe(true);
  });
  it("takes the quantity from either side", () => {
    expect(brief(read("10 Wired earphone 500 5,000\nPhone battery 2,000 6 12,000"))).toEqual([["Wired earphone", 10, 500], ["Phone battery", 6, 2000]]);
  });
  it("copes with dirt, smudges and hidden quantities on till paper", () => {
    const r = read("10 Type C cord 800 8,000 fF\nB® 4 Power bank 20000mah 12,000 48,000\n10 Type c cord 800 g,000\na4 Power pank 20000mah 12,000 48,000\ng Flash 32GB 2,800 16,800");
    expect(brief(r)).toEqual([["Type C cord", 10, 800], ["Power bank 20000mah", 4, 12000], ["Type C cord", 10, 800], ["Power bank 20000mah", 4, 12000], ["Flash 32GB", 6, 2800]]);
    expect(r.lines.map((l) => l.unsure)).toEqual([false, false, true, true, true]);
  });
  it("shows a line it can't price instead of dropping it", () => {
    const r = read("5 Fast charger 20W 3,500 17,500\n4 Phone battery ###\nTOTAL 25,500\nCome again 7 days");
    expect(brief(r)).toEqual([["Fast charger 20W", 5, 3500], ["Phone battery", 4, 0]]);
    expect(r.lines[1].unsure).toBe(true);
  });
  it("reads a pasted list", () => {
    expect(brief(read("10 type c cord 800\n5pcs flash 32gb @ 2.5k\n- wired earphone x20 ₦500\nflash 64GB 3 4000", false))).toEqual([["Type C cord", 10, 800], ["Flash 32GB", 5, 2500], ["Wired earphone", 20, 500], ["Flash 64GB", 3, 4000]]);
  });
  it("flags sums that don't agree and prices with no quantity", () => {
    expect(read("Type C cord 10 800 9,000\niPhone cord 1,500").lines.map((l) => l.unsure)).toEqual([true, true]);
  });
  it("offers the nearest products to pick from, other sizes included", () => {
    expect(closest("Flash 128GB", list).map((p) => p.name).slice(0, 2).sort()).toEqual(["Flash 32GB", "Flash 64GB"]);
    expect(closest("Typ C cabl", list)[0].name).toBe("Type C cord");
    expect(closest("Ring light", list)).toEqual([]);
    expect(closest("Flash 128GB", list, 1, 0.9)).toEqual([]);
  });
  it("keeps the paper's own name, and says when the match is a guess", () => {
    expect(read("6 Powr bnk 20000mah 12,000 72,000").lines[0]).toMatchObject({ read: "Powr bnk 20000mah", name: "Power bank 20000mah", unsure: false, guess: true });
  });
  it("is certain only when the name is the same; anything less is a question", () => {
    const shop = ["5W ITEL", "ITEL 5W", "FLASH 4GB", "FLASH 8GB", "ORAIMO IPH", "ORAIMO IPH CUP", "Oraimo space bud", "Oraimo space bud neo", "Itel power bank 20@ms"].map((name) => ({ id: name, name }));
    const sure = (n: string) => { const m = matchProduct(n, shop); return m?.exact ? m.item.name : null; };
    expect(sure("Flash 8GB")).toBe("FLASH 8GB");
    expect(sure("ITEL Powerbank 20,000 mah")).toBe("Itel power bank 20@ms"); // the same thing, written another way
    expect(sure("Itel 5 watts")).toBeNull(); // two products fit
    expect(sure("Flash 16GB")).toBeNull();
    expect(sure("Oraimo space buds")).toBeNull();
    expect(sure("Oraimo lPH")).toBeNull();
  });
  it("trusts a photo's numbers only when the sums prove them", () => {
    expect(read("5 Fast charger 20W 3,500\n10 Type C cord 800").lines.map((l) => l.unsure)).toEqual([true, true]);
    expect(read("5 Fast charger 20W 3,500\n10 Type C cord 800\nTOTAL 25,500").lines.map((l) => l.unsure)).toEqual([false, false]);
  });
  it("matches misspellings but never a different size", () => {
    expect(matchProduct("Typ C cod", list)?.item.name).toBe("Type C cord");
    expect(matchProduct("Flash 128GB", list)).toBeNull();
    expect(matchProduct("Power bank 10000mah", list)).toBeNull();
  });
});
