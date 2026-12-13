import { execFileSync } from "node:child_process";

// Resend answers a refused message with { error } and does not throw, so a bare send looks successful.
// lib/deliver.ts checks the answer. The campaign step checks it itself and keeps the answer per recipient.
it("sends through Resend only where the answer is checked", () => {
  const files = execFileSync("git", ["grep", "-lE", "emails\\.send\\(|new Resend\\(", "--", "*.ts", "*.tsx", ":!*.test.ts", ":!docs"], {
    encoding: "utf8",
  });
  expect(files.trim().split("\n").sort()).toEqual([
    "inngest/functions/campaigns/send-step.ts",
    "lib/deliver.ts",
    "lib/resend.ts",
  ]);
});
