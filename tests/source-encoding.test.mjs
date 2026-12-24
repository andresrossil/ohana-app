import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../", import.meta.url));
const decoder = new TextDecoder("utf-8", { fatal: true });
const textFile = /\.(?:[cm]?js|tsx?|jsx|css|html|json|svg|webmanifest)$/i;
const corruption = /\uFFFD|[ÃÂ][\u0080-\u00BF]|â[€‚„…†‡‰‹‘’“”•–—˜™›]|ðŸ/;

function checkText(path) {
  const source = decoder.decode(readFileSync(join(root, path)));
  assert.doesNotMatch(source, corruption, `Damaged text in ${path}`);
}

function checkDirectory(path) {
  for (const entry of readdirSync(join(root, path), { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) checkDirectory(child);
    else if (textFile.test(entry.name)) checkText(child);
  }
}

test("application and document sources contain valid UTF-8 without damaged literals", () => {
  checkText("index.html");
  for (const path of ["src", "public", "supabase/functions"]) checkDirectory(path);
});
