import { test, expect } from "@playwright/test";
import { htmlToText } from "../../app/[locale]/(routes)/emails/components/html-to-text";

// htmlToText needs the browser's DOMParser (jest here has no DOM), so it runs in a real page.
// The page is empty; nothing is loaded from the app.
const inBrowser = async (page: import("@playwright/test").Page, html: string) => {
  await page.setContent("<!doctype html><title>t</title>");
  return page.evaluate(([src, input]) => (new Function(`return (${src})`)() as (h: string) => string)(input), [htmlToText.toString(), html]);
};

test("an HTML mail becomes plain text with lists, tables and paragraphs on their own lines", async ({ page }) => {
  const html =
    "<html><head><title>Offer</title><style>p { color: red }</style><script>window.ran = 1</script></head><body>" +
    "<h1>Nabídka</h1><p>Hello&nbsp;Anna,</p>" +
    "<ul><li>Jedna</li><li>Dvě</li><li>Tři</li></ul>" +
    "<table><tr><th>Zboží</th><th>Cena</th></tr><tr><td>Krabice</td><td>10 &amp; 20 &lt;EUR&gt;</td></tr></table>" +
    "<blockquote>Quoted</blockquote>Thanks<br>Bob<script>window.ran = 2</script><noscript>no</noscript><template>tpl</template>" +
    "</body></html>";
  const text = await inBrowser(page, html);
  expect(text).toBe("Nabídka\nHello Anna,\nJedna\nDvě\nTři\nZboží\tCena\nKrabice\t10 & 20 <EUR>\nQuoted\nThanks\nBob");
  expect(await page.evaluate(() => (window as unknown as { ran?: number }).ran)).toBeUndefined();
});
