// Builds the iPhone reader (mobile-reader/app) into dist-mobile-reader/.
// The reading engine is the Chrome extension's own code, copied as is, so
// both stay the same; vendored libraries come from node_modules.
import { copyFileSync, cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import ts from "typescript";

const root = fileURLToPath(new URL("..", import.meta.url));
const app = path.join(root, "mobile-reader/app");
const out = path.join(root, "dist-mobile-reader");

rmSync(out, { recursive: true, force: true });
cpSync(app, out, { recursive: true });

mkdirSync(path.join(out, "lib"), { recursive: true });
for (const name of ["core.js", "bionic.js", "quickread.js", "reader.js"]) {
  copyFileSync(path.join(root, "chrome-extension/content", name), path.join(out, "lib", name));
}

mkdirSync(path.join(out, "vendor"), { recursive: true });
const literata = "node_modules/@fontsource-variable/literata";
const vendor = {
  "literata.woff2": `${literata}/files/literata-latin-standard-normal.woff2`,
  "literata-italic.woff2": `${literata}/files/literata-latin-standard-italic.woff2`,
  "literata-LICENSE.txt": `${literata}/LICENSE`,
  "purify.min.js": "node_modules/dompurify/dist/purify.min.js",
  "marked.umd.js": "node_modules/marked/lib/marked.umd.js",
  "pdf.min.mjs": "node_modules/pdfjs-dist/build/pdf.min.mjs",
  "pdf.worker.min.mjs": "node_modules/pdfjs-dist/build/pdf.worker.min.mjs"
};
for (const [name, source] of Object.entries(vendor)) copyFileSync(path.join(root, source), path.join(out, "vendor", name));

// Local PDF image codecs for scanned papers (no remote fetch or script eval).
const codecs = path.join(root, "node_modules/pdfjs-dist/wasm");
for (const name of readdirSync(codecs)) {
  if (name.endsWith("_nowasm_fallback.js") || name.startsWith("LICENSE")) {
    copyFileSync(path.join(codecs, name), path.join(out, "vendor", name));
  }
}
cpSync(path.join(root, "node_modules/pdfjs-dist/standard_fonts"), path.join(out, "vendor/fonts"), { recursive: true });

// Reuse the desktop WebKit shims, including async iteration of PDF streams.
const compat = readFileSync(path.join(root, "src/lib/pdfRuntimeCompatibility.ts"), "utf8");
const { outputText } = ts.transpileModule(compat, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
});
writeFileSync(path.join(out, "vendor/pdf-compat.js"), outputText);

// Service worker: cache every built file, versioned by content.
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (name !== "sw.js") files.push(path.relative(out, full).split(path.sep).join("/"));
  }
};
walk(out);
files.sort();
const hash = createHash("sha256");
for (const file of files) hash.update(file).update(readFileSync(path.join(out, file)));
const version = hash.digest("hex").slice(0, 12);
const cached = ["./", ...files.filter((file) => file !== "index.html")];
const swPath = path.join(out, "sw.js");
writeFileSync(swPath, readFileSync(swPath, "utf8").replace("__VERSION__", version).replace("__FILES__", JSON.stringify(cached)));

console.log(`dist-mobile-reader/ · ${files.length + 1} files · version ${version}`);
