import { beforeEach, describe, expect, it } from "vitest";
import { workspaceStorage } from "@/lib/workspace-storage";

describe("workspace storage isolation", () => {
  beforeEach(() => localStorage.clear());
  it("does not expose legacy or other-account values through the application", () => {
    localStorage.setItem("csvData", "legacy");
    workspaceStorage("alice").setItem("csvData", "alice data");
    expect(workspaceStorage("bob").getItem("csvData")).toBeNull();
    expect(workspaceStorage("alice").getItem("csvData")).toBe("alice data");
    expect(localStorage.getItem("csvData")).toBe("legacy");
  });
  it("clearing one account does not erase another account", () => {
    workspaceStorage("alice").setItem("history", "a");
    workspaceStorage("bob").setItem("history", "b");
    workspaceStorage("alice").removeItem("history");
    expect(workspaceStorage("alice").getItem("history")).toBeNull();
    expect(workspaceStorage("bob").getItem("history")).toBe("b");
  });
});
