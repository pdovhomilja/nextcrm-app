import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";

// The store keeps one body per key, like S3: a second upload to the same key replaces the first.
const files = new Map<string, unknown>();
jest.mock("@/lib/minio", () => ({
  MINIO_BUCKET: "bucket",
  minioClient: {
    send: async (command: PutObjectCommand | GetObjectCommand) => {
      if (command instanceof PutObjectCommand) return void files.set(command.input.Key!, command.input.Body);
      return { Body: files.get(command.input.Key!) };
    },
  },
  presignGet: jest.fn(),
}));

import { getInvoicePdfStream, uploadInvoicePdf } from "@/lib/invoices/storage";

it("never replaces an earlier PDF of the invoice", async () => {
  files.set("invoices/i1.pdf", "issued before versions were kept");

  const first = await uploadInvoicePdf("i1", Buffer.from("first"));
  const second = await uploadInvoicePdf("i1", Buffer.from("second"));

  expect(await getInvoicePdfStream("invoices/i1.pdf")).toBe("issued before versions were kept");
  expect(await getInvoicePdfStream(first)).toEqual(Buffer.from("first"));
  expect(await getInvoicePdfStream(second)).toEqual(Buffer.from("second"));
  expect(second).toMatch(/^invoices\/i1\/.+\.pdf$/);
});
