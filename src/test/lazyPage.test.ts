import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadPage } from "@/lib/lazyPage";

describe("loading a page's code", () => {
  beforeEach(() => sessionStorage.clear());
  it("tries again after one failure", async () => {
    const get = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValue("page");
    const reload = vi.fn();
    expect(await loadPage(get, reload, 0)).toBe("page");
    expect(reload).not.toHaveBeenCalled();
  });
  it("reloads once, then shows the error instead of looping", async () => {
    const get = vi.fn().mockRejectedValue(new Error("gone"));
    const reload = vi.fn();
    void loadPage(get, reload, 0);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    await expect(loadPage(get, reload, 0)).rejects.toThrow("gone");
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
