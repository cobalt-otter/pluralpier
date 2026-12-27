import { build } from "esbuild";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import "./notices.mjs";

const read = (path) => readFileSync(path, "utf8").replace(/\r\n?/g, "\n");
const html = read("web/index.html");
const stylesheet = /<link\b(?=[^>]*\brel="stylesheet")(?=[^>]*\bhref="\.\/app\.css")[^>]*>/i;
const script = /<script\b(?=[^>]*\bsrc="\.\/app\.js")[^>]*>\s*<\/script>/i;
const charset = /<meta\b[^>]*charset=["']?utf-8["']?\s*\/?>/i;
if (!stylesheet.test(html) || !script.test(html) || !charset.test(html) ||
    !html.includes("./mark.svg") || /content-security-policy/i.test(html)) {
  throw new Error("Expected the local PluralPier HTML entry with an explicit UTF-8 charset");
}
const license = read("LICENSE");
const thirdParty = read("THIRD_PARTY_NOTICES.md");
const icon = read("web/mark.svg");
const css = read("web/app.css");
const bundle = await build({
  entryPoints: ["web/app.ts"],
  format: "iife", platform: "browser", bundle: true, target: "es2022",
  minify: true, charset: "utf8", write: false, legalComments: "none",
});
const js = bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const csp = (text) => text ? "'sha256-" + createHash("sha256").update(text).digest("base64") + "'" : "'self'";
function protect(doc, embed) {
  const directives = [
    "default-src 'none'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'",
    "img-src " + (embed ? "data:" : "'self' data:"),
    "style-src " + csp(embed ? css : null), "script-src " + csp(embed ? js : null),
  ].join("; ");
  return doc.replace(charset, (tag) =>
    tag + '\n    <meta http-equiv="Content-Security-Policy" content="' + directives + '">' +
    '\n    <meta name="referrer" content="no-referrer">');
}

if (/<\/style/i.test(css) || /-->/.test(license + thirdParty)) throw new Error("Unsafe inline build input");
const portable = protect(html, true)
  .replaceAll("./mark.svg", "data:image/svg+xml;base64," + Buffer.from(icon).toString("base64"))
  .replace(stylesheet, () => "<style>" + css + "</style>")
  .replace(script, "")
  .replace(/<\/body>/i, () => "<script>" + js + "</script>\n</body>")
  .replace(/<\/html>/i, () => "<!--\n" + license + "\n" + thirdParty + "-->\n</html>");
if (!portable.includes("<script>" + js) || !portable.includes(license) ||
    /<(?:link|script|img)\b[^>]*(?:href|src)="\.\//i.test(portable))
  throw new Error("Incomplete portable build");
mkdirSync("site", { recursive: true });
mkdirSync("portable", { recursive: true });
for (const [path, body] of Object.entries({
  "index.html": protect(html, false),
  "app.css": css,
  "app.js": js,
  "mark.svg": icon,
  ".nojekyll": "",
  "LICENSE.txt": license,
  "THIRD_PARTY_NOTICES.txt": thirdParty,
})) writeFileSync("site/" + path, body);
writeFileSync("portable/pluralpier.html", portable);
console.log("Built the static workbench and one-file edition");
