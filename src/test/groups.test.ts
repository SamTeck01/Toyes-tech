import { describe, expect, it } from "vitest";
import { GROUPS, groupOf, groupsIn } from "@/lib/groups";
import { realPhoto } from "@/lib/realPhoto";

const g = (name: string, subcategory: string | null = null, category = "Gadgets") => groupOf({ name, category, subcategory });

describe("categories", () => {
  it("fixes items the old POS filed in the wrong place", () => {
    expect(g("WIRELESS KEYBOARD", "System Charger")).toBe("Laptops & computer");
    expect(g("MOUSE WIRED", "Padwired")).toBe("Laptops & computer");
    expect(g("16 pro max iPhone charger", "Battery")).toBe("Chargers & cords");
    expect(g("POWER CORD laptop", "Charger")).toBe("Laptop chargers");
    expect(g("TECNO 20,000MAH POWERBANK", "Power & Charging")).toBe("Power banks");
  });
  it("trusts the old type when the name says nothing", () => {
    expect(g("DELL 1", "System Charger")).toBe("Laptop chargers");
    expect(g("SAMSUNG TYPE C", "Earphone")).toBe("Earphones & audio");
    expect(g("DOUBLE PAD WIRED", "Padwired")).toBe("Gaming");
    expect(g("34BT", "Battery")).toBe("Phone parts & cases");
  });
  it("guesses a new product from its name", () => {
    expect(g("ORAIMO SPACEBUDS NEO PLUS")).toBe("Earphones & audio");
    expect(g("17PRO MAX CHARGER")).toBe("Chargers & cords");
    expect(g("iPhone 13 pouch")).toBe("Phone parts & cases");
    expect(g("Samsung A15")).toBe("Phones");
    expect(g("Something new")).toBe("Other");
  });
  it("keeps the category a manager picked", () => {
    for (const x of GROUPS) expect(g("Wireless mouse", x, "Phones")).toBe(x);
  });
  it("lists only the categories in use, in a fixed order", () => {
    expect(groupsIn([{ name: "Solar", subcategory: "Solar" }, { name: "POP10", category: "Phones" }])).toEqual(["Phones", "Light & power"]);
  });
});

describe("product photos", () => {
  it("shows only photos the shop uploaded", () => {
    const real = "https://x.supabase.co/storage/v1/object/public/product-images/s1/a.jpg";
    expect(realPhoto(real)).toBe(real);
    expect(realPhoto("/images/pos/charger.jpg")).toBeNull();
    expect(realPhoto(null)).toBeNull();
  });
});
