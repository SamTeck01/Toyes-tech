import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const cloud = vi.hoisted(() => ({ store: "hq" }));
vi.mock("@/lib/supabase", () => ({
  signInStaff: vi.fn(), markDeliberateSignOut: vi.fn(),
  supabase: {
    from: (table: string) => table === "staff"
      ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { store_id: cloud.store } }) }) }) }
      : { select: () => ({ eq: () => ({ order: async () => ({ data: [{ id: "park", code: "P", name: "Park 1" }, { id: "hq", code: "H", name: "Head Quarter" }] }) }) }) },
    rpc: async () => ({ data: { code: "T2" }, error: null }),
  },
}));
import { followStore } from "@/pos/session";
import { configureServer, getDevice, recordSale, setDevice, NetworkError, type PosServer } from "@/pos/engine";
import { localDb, resetLocalDb, setMeta } from "@/pos/localdb";

const line = { product_id: "park-cord", name: "Cord", unit_price: 1000, quantity: 1 };
let sent: Record<string, unknown>[], online: boolean;
const server: PosServer = {
  async submitSale(p) { if (!online) throw new NetworkError("x"); sent.push(p); },
  async saveShift() {},
  async pull(store) { return { products: [{ id: `${store}-cord`, name: "Cord", brand: null, category: "Gadgets", subcategory: null, condition: null, base_price: 1000, image: null, barcode: null }], inventory: [{ product_id: `${store}-cord`, qty: 5, price: null, low_stock_at: 2 }], staff: [] }; },
  async notify() {},
};
const signedIn = (role: "cashier" | "super_admin") => setMeta("me", { id: "c1", full_name: "F", username: "f", role, store_id: "park", pin_hash: null });
const sell = () => recordSale({ cashier: { id: "c1", full_name: "F" }, lines: [line], discount: 0, payments: [{ method: "cash", amount: 1000 }] } as Parameters<typeof recordSale>[0]);

beforeEach(async () => {
  await resetLocalDb(`follow-${crypto.randomUUID()}`);
  sent = []; online = true; cloud.store = "hq";
  configureServer(server);
  await setDevice({ device_id: "d1", device_code: "T1", store_id: "park", store_code: "P", store_name: "Park 1" });
  await signedIn("cashier");
});

describe("a till follows its cashier to their new store", () => {
  it("moves the till and swaps the products", async () => {
    expect(await followStore()).toBe("Head Quarter");
    expect((await getDevice())?.store_id).toBe("hq");
    expect((await localDb.products.toArray()).map((p) => p.id)).toEqual(["hq-cord"]);
    expect(await followStore()).toBeNull();
  });
  it("stays put with unsent sales, then sends them under the old store first", async () => {
    online = false;
    await sell();
    expect(await followStore()).toBeNull();
    expect((await getDevice())?.store_id).toBe("park");
    online = true;
    expect(await followStore()).toBe("Head Quarter");
    expect(sent.map((s) => s.store_id)).toEqual(["park"]);
  });
  it("leaves the till alone for the owner, or when nothing changed", async () => {
    cloud.store = "park";
    expect(await followStore()).toBeNull();
    cloud.store = "hq"; await signedIn("super_admin");
    expect(await followStore()).toBeNull();
    expect((await getDevice())?.store_id).toBe("park");
  });
});
