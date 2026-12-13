import ExcelJS from "exceljs";
import {
  buildTargetsCsv,
  buildTargetsXlsxBuffer,
} from "@/lib/spreadsheet/export-targets";
import { parseSpreadsheetFile } from "@/lib/spreadsheet/parse";
import { TARGET_FIELDS } from "@/lib/spreadsheet/target-fields";

const col = (key: string) => TARGET_FIELDS.findIndex((f) => f.key === key);

describe("buildTargetsCsv", () => {
  it("returns only the label header row for empty input", () => {
    expect(buildTargetsCsv([])).toBe(
      TARGET_FIELDS.map((f) => f.label).join(",")
    );
  });

  it("emits one row per target in field order, nulls as empty strings", () => {
    const csv = buildTargetsCsv([
      { last_name: "Doe", first_name: null, email: "jane@acme.com" },
    ]);
    const lines = csv.split("\n");
    expect(lines).toHaveLength(2);
    const cells = lines[1].split(",");
    expect(cells).toHaveLength(TARGET_FIELDS.length);
    expect(cells[col("last_name")]).toBe("Doe");
    expect(cells[col("first_name")]).toBe("");
    expect(cells[col("email")]).toBe("jane@acme.com");
  });

  it("escapes quotes, commas and newlines", () => {
    const csv = buildTargetsCsv([
      { last_name: 'Do"e', company: "Acme, Inc.", description: "l1\nl2" },
    ]);
    expect(csv).toContain('"Do""e"');
    expect(csv).toContain('"Acme, Inc."');
    expect(csv).toContain('"l1\nl2"');
  });
});

describe("values a spreadsheet would read as a formula", () => {
  const companyCell = (company: string) => {
    const row = buildTargetsCsv([{ company }]).split("\n").slice(1).join("\n");
    return row.replace(/^,*|,*$/g, "");
  };

  it.each([
    ["=SUM(1,2)", `"'=SUM(1,2)"`],
    ["+SUM(1)", "'+SUM(1)"],
    ["-SUM(1)", "'-SUM(1)"],
    ["@SUM(1)", "'@SUM(1)"],
    ["\t=1", `"'\t=1"`],
    ["\r=1", `"'\r'=1"`],
    ["a\r=1", `"a\r'=1"`],
    ["a\n=1", `"a\n'=1"`],
    ["a;=1", `"a;'=1"`],
    ['a;"=1;b', `"a;'""=1;b"`],
    [" =1", "' =1"],
    ["\uff1d1", "'\uff1d1"],
  ])("writes %j as text", (value, cell) => {
    expect(companyCell(value)).toBe(cell);
  });

  it.each(["+420 777 123 456", "+1 (555) 123-4567", "+49.30/1234", "Acme = us", "a@b.cz", "Brno-město"])("leaves %s as it is", (value) => {
    expect(companyCell(value)).toBe(value);
  });

  it("gives the same data back when the file is imported again", async () => {
    const values = ["=SUM(1,2)", "+SUM(1)", "-SUM(1)", "@handle", "\t=1", "\r=1", "+420 777 123 456", "'=1", "''+x", "'quoted'", "O'Neil", "- note\n- note",
      "a;=1", "a;'=1", ";;+x", 'a;"=1;b', "a\r\n=1", " =1", "\uff1d1"];
    const csv = buildTargetsCsv(values.map((company) => ({ last_name: "Doe", company })));
    const rows = await parseSpreadsheetFile(new File([csv], "targets.csv"));
    expect(rows.map((r) => r[TARGET_FIELDS[col("company")].label])).toEqual(values);
  });
});

describe("buildTargetsXlsxBuffer", () => {
  it("round-trips headers and values through exceljs", async () => {
    const buffer = await buildTargetsXlsxBuffer([
      { last_name: "Doe", email: "jane@acme.com", first_name: null },
    ]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const sheet = wb.worksheets[0];
    expect(sheet.getRow(1).getCell(1).text).toBe(TARGET_FIELDS[0].label);
    expect(sheet.getRow(1).getCell(TARGET_FIELDS.length).text).toBe(
      TARGET_FIELDS[TARGET_FIELDS.length - 1].label
    );
    expect(sheet.getRow(2).getCell(col("last_name") + 1).text).toBe("Doe");
    expect(sheet.getRow(2).getCell(col("email") + 1).text).toBe(
      "jane@acme.com"
    );
    expect(sheet.getRow(2).getCell(col("first_name") + 1).text).toBe("");
  });
});
