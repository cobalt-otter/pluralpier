import { build } from "esbuild";
import { chmodSync, copyFileSync, mkdirSync, readFileSync } from "node:fs";
import "./notices.mjs";

// Include notices in each standalone JS artifact, including when copied on its own.
const notices = ["LICENSE", "THIRD_PARTY_NOTICES.md"].map((file) =>
  readFileSync(file, "utf8").replace(/\r\n?/g, "\n").trimEnd()).join("\n\n");
if (notices.includes("*/")) throw new Error("License would close the notice block");
for (const name of ["index", "cli"]) {
  const file = "dist/" + name + ".js";
  const result = await build({
    entryPoints: ["src/" + name + ".ts"], outfile: file,
    platform: name === "cli" ? "node" : "neutral", mainFields: ["module", "main"],
    format: "esm", target: "es2022", bundle: true, charset: "utf8",
    legalComments: "none", metafile: true, banner: { js: "/*!\n" + notices + "\n*/" },
  });
  if (result.metafile.outputs[file].imports.some((imp) => !imp.path.startsWith("node:")))
    throw new Error("Unbundled runtime dependency in " + file);
}
chmodSync("dist/cli.js", 0o755);
mkdirSync("portable", { recursive: true });
copyFileSync("dist/cli.js", "portable/pluralpier.mjs");
