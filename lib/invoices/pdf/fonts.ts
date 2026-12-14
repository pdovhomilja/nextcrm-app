import path from "node:path";
import { Font } from "@react-pdf/renderer";

const file = (name: string) => path.join(process.cwd(), "lib/invoices/pdf/fonts", name);

Font.register({
  family: "Noto Sans",
  fonts: [
    { src: file("NotoSans-Regular.ttf"), fontWeight: 400 },
    { src: file("NotoSans-Bold.ttf"), fontWeight: 700 },
  ],
});
Font.register({
  family: "Vazirmatn",
  fonts: [
    { src: file("Vazirmatn-Regular.ttf"), fontWeight: 400 },
    { src: file("Vazirmatn-Bold.ttf"), fontWeight: 700 },
  ],
});

/** Latin and Cyrillic first; a character missing there is taken from the Arabic font. */
export const PDF_FONTS = ["Noto Sans", "Vazirmatn"];
