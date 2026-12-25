import sharp from "sharp";

/**
 * The uploaded logo as a small, plain PNG, or null when the file is not a PNG, JPEG or WebP image.
 * Always converted: the PDF renderer fails on some valid images, and then no invoice would get a PDF.
 */
export async function normalizeLogo(file: Buffer): Promise<Buffer | null> {
  try {
    const image = sharp(file, { limitInputPixels: 50_000_000 });
    const { format } = await image.metadata();
    if (format !== "png" && format !== "jpeg" && format !== "webp") return null;
    return await image.rotate().resize({ width: 800, height: 300, fit: "inside", withoutEnlargement: true }).png().toBuffer();
  } catch {
    return null;
  }
}
