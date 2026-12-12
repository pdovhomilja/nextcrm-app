import { execFileSync } from "child_process";
import { readFileSync } from "fs";

// The UI is mirrored for right-to-left locales, so spacing, borders, corners and
// positions have to name the start/end side, not left/right.
const PHYSICAL =
  /(?<![\w-])(?:[^\s"'`]*:)?-?(?:(?:ml|mr|pl|pr|scroll-m[lr]|scroll-p[lr])-(?:\d|\[|auto|px|full)|(?:left|right)-(?:\d+(?!\/)\b|px|full|auto)|text-(?:left|right)(?![\w-])|float-(?:left|right)|border-[lr](?![\w])|rounded-(?:l|r|tl|tr|bl|br)(?![\w]))/g;

function physicalClasses(source: string) {
  return source.match(PHYSICAL) ?? [];
}

describe("logical Tailwind classes", () => {
  it("recognises physical classes and leaves logical or centered ones alone", () => {
    expect(
      physicalClasses(`"ml-2 sm:pr-4 -right-2 md:text-left border-l-2 rounded-tl-md"`),
    ).toEqual(["ml-2", "sm:pr-4", "-right-2", "md:text-left", "border-l", "rounded-tl"]);
    expect(
      physicalClasses(`"ms-2 pe-4 start-2 text-end border-s rounded-ss-md left-1/2 left-[50%] mx-auto"`),
    ).toEqual([]);
  });

  it("keeps the app, shared components and plugins free of physical classes", () => {
    const files = execFileSync("git", ["ls-files", "-z", "app", "components", "plugins"], {
      encoding: "utf8",
    })
      .split("\0")
      .filter((f) => f.endsWith(".tsx") && !f.includes("__tests__") && !f.startsWith("app/api/"));

    const found = files.flatMap((f) =>
      physicalClasses(readFileSync(f, "utf8")).map((c) => `${f}: ${c}`),
    );

    expect(files.length).toBeGreaterThan(100);
    expect(found).toEqual([]);
  });
});
