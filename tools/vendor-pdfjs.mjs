// Maintainers only. See README for the pinned npm packages and rebuild steps.
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const source = resolve(process.argv[2]);
const version = JSON.parse(readFileSync(resolve(source, "package.json"))).version;

// Classic scripts allow opening index.html directly, where module imports
// can fail because local files have opaque origins. PDF.js exposes globals.
for (const name of ["pdf", "pdf.worker"]) {
  const file = resolve(source, "legacy/build", name + ".mjs");
  let input = readFileSync(file, "utf8");
  if (name === "pdf.worker") {
    // Make both optional image decoders available offline, without fetch or WASM.
    const dynamic = /await import\([^)]*\$\{this\._noWasmFilename\}[^)]*\)/g;
    if (input.match(dynamic)?.length !== 1) throw Error("Review PDF.js decoder imports");
    input = input.replace(dynamic, `(this._noWasmFilename === "jbig2_nowasm_fallback.js"
      ? await import("./wasm/jbig2_nowasm_fallback.js")
      : await import("./wasm/openjpeg_nowasm_fallback.js"))`);
  }
  const output = execFileSync("esbuild", [
    "--bundle", "--minify", "--format=iife", "--target=es2022",
    "--define:import.meta.url=self.location.href",
    "--external:node:*", "--external:fs", "--external:canvas",
  ], { input, cwd: source, maxBuffer: 8 * 1024 * 1024 });
  const banner = `/*! PDF.js ${version} | Mozilla Foundation | Apache-2.0 | See LICENSE and LICENSE_* in utils/ | Built with tools/vendor-pdfjs.mjs */\n`;
  writeFileSync(`utils/${name}.min.js`, banner + output);
}

for (const file of ["LICENSE", "wasm/LICENSE_JBIG2", "wasm/LICENSE_PDFJS_JBIG2",
                    "wasm/LICENSE_OPENJPEG", "wasm/LICENSE_PDFJS_OPENJPEG"]) {
  copyFileSync(resolve(source, file), "utils/" + file.split("/").pop());
}
