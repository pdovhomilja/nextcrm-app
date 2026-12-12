/**
 * ProfileHero shows the signed-in user's own role, translated, not a fixed "Admin".
 */
import fs from "fs";
import path from "path";
import React from "react";
import { AppRole } from "@prisma/client";

// ts-jest compiles JSX to React.createElement (jsx: "react"), which the component file needs in scope.
(globalThis as any).React = React;

jest.mock("next-intl/server", () => ({
  getTranslations: jest.fn(),
}));
jest.mock(
  "@/app/[locale]/(routes)/profile/components/ProfileHeroAvatar",
  () => ({ ProfileHeroAvatar: () => null })
);

import { getTranslations } from "next-intl/server";
import { ProfileHero } from "@/app/[locale]/(routes)/profile/components/ProfileHero";

const localesDir = path.join(process.cwd(), "locales");
const localeFiles = fs.readdirSync(localesDir).filter((f) => f.endsWith(".json"));

function messages(file: string) {
  return JSON.parse(fs.readFileSync(path.join(localesDir, file), "utf8"));
}

// Resolve "hero.roles.admin" against ProfilePage the way next-intl does.
function translatorFor(file: string) {
  const page = messages(file).ProfilePage;
  return (key: string) =>
    key.split(".").reduce<any>((o, k) => (o == null ? o : o[k]), page) ?? key;
}

// Collect every string in the returned element tree.
function texts(node: any): string[] {
  if (node == null || typeof node === "boolean") return [];
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(texts);
  return texts(node.props?.children);
}

const user = (role: string) =>
  ({ name: "Ada", email: "ada@example.com", avatar: null, role } as any);

describe("ProfileHero role badge", () => {
  it("renders the translated role of the user, not a fixed label", async () => {
    (getTranslations as jest.Mock).mockResolvedValue(translatorFor("en.json"));
    const rendered = async (role: string) =>
      texts(await ProfileHero({ data: user(role) }));

    expect(await rendered("user")).toContain("User");
    expect(await rendered("manager")).toContain("Manager");
    expect(await rendered("admin")).toContain("Admin");
    expect(await rendered("partner")).toContain("Partner");
    expect(await rendered("user")).not.toContain("Admin");
  });

  it.each(localeFiles)("%s translates every AppRole", (file) => {
    const roles = messages(file).ProfilePage.hero.roles;
    for (const role of Object.values(AppRole)) {
      expect(typeof roles[role]).toBe("string");
      expect(roles[role].length).toBeGreaterThan(0);
    }
  });
});
