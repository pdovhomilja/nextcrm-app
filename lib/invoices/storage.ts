import { randomUUID } from "node:crypto";
import { PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { minioClient, MINIO_BUCKET, presignGet } from "@/lib/minio";

// A new key for every upload: the PDF a customer already has is never overwritten.
function invoiceKey(invoiceId: string) {
  return `invoices/${invoiceId}/${randomUUID()}.pdf`;
}

export async function uploadInvoicePdf(invoiceId: string, pdf: Buffer): Promise<string> {
  const key = invoiceKey(invoiceId);
  await minioClient.send(
    new PutObjectCommand({
      Bucket: MINIO_BUCKET,
      Key: key,
      Body: pdf,
      ContentType: "application/pdf",
    }),
  );
  return key;
}

export async function getInvoicePdfStream(key: string) {
  const res = await minioClient.send(
    new GetObjectCommand({ Bucket: MINIO_BUCKET, Key: key }),
  );
  return res.Body;
}

export async function getInvoicePdfPresignedUrl(
  key: string,
  expirySeconds = 300,
): Promise<string> {
  return presignGet(key, expirySeconds);
}

export async function uploadInvoiceAttachment(
  invoiceId: string,
  attachmentId: string,
  buf: Buffer,
  mime: string,
): Promise<string> {
  const key = `invoices/${invoiceId}/attachments/${attachmentId}`;
  await minioClient.send(
    new PutObjectCommand({
      Bucket: MINIO_BUCKET,
      Key: key,
      Body: buf,
      ContentType: mime,
    }),
  );
  return key;
}

export async function uploadInvoiceLogo(png: Buffer): Promise<string> {
  const key = `invoices/logo/${randomUUID()}.png`;
  await minioClient.send(
    new PutObjectCommand({ Bucket: MINIO_BUCKET, Key: key, Body: png, ContentType: "image/png" }),
  );
  return key;
}

/** The logo as a data URL. Undefined when there is none or it cannot be read: an invoice is never held up by its logo. */
export async function getInvoiceLogo(key: string | null | undefined): Promise<string | undefined> {
  if (!key) return undefined;
  try {
    const res = await minioClient.send(new GetObjectCommand({ Bucket: MINIO_BUCKET, Key: key }));
    return `data:image/png;base64,${await res.Body!.transformToString("base64")}`;
  } catch (err) {
    console.error("[INVOICE_LOGO] could not be read:", err);
    return undefined;
  }
}
