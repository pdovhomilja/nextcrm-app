import { cn } from "@/lib/utils";

describe("cn with logical (RTL-aware) classes", () => {
  it.each([
    ["ps-8 pe-2", "px-3", "px-3"],
    ["ms-2 me-4", "mx-1", "mx-1"],
    ["start-2 end-4", "inset-x-0", "inset-x-0"],
    ["border-s border-e", "border-x-0", "border-x-0"],
  ])("lets an override replace both sides: %s + %s", (base, override, expected) => {
    expect(cn(base, override)).toBe(expected);
  });

  it("keeps a one-sided override next to the two-sided default", () => {
    expect(cn("px-3", "ps-8")).toBe("px-3 ps-8");
  });
});
