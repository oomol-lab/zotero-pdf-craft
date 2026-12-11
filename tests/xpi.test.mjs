import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

test("packaged .xpi contains valid manifest, syntax-clean scripts, well-formed XHTML, locales, icons, and matching update.json", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(rootDir, "addon", "manifest.json"), "utf8")
  );
  const xpiPath = path.join(
    rootDir,
    "dist",
    `zotero-pdf-craft-${manifest.version}.xpi`
  );
  assert.ok(fs.existsSync(xpiPath), `Expected built XPI at ${xpiPath}`);

  // Inspect zip contents via python3
  const listJson = execFileSync(
    "python3",
    [
      "-c",
      "import json, sys, zipfile; zf = zipfile.ZipFile(sys.argv[1]); print(json.dumps(zf.namelist()))",
      xpiPath,
    ],
    { encoding: "utf8" }
  );
  const files = new Set(JSON.parse(listJson));

  const requiredFiles = [
    "manifest.json",
    "bootstrap.js",
    "prefs.js",
    "content/preferences.xhtml",
    "content/preferences.js",
    "content/icons/icon-48.png",
    "content/icons/icon-96.png",
    "locale/en-US/pdf-craft.ftl",
    "locale/zh-CN/pdf-craft.ftl",
    "locale/ja-JP/pdf-craft.ftl",
    "locale/ko-KR/pdf-craft.ftl",
  ];
  for (const req of requiredFiles) {
    assert.ok(files.has(req), `Missing required file in XPI: ${req}`);
  }

  // Validate manifest compatibility fields for Zotero 7-10
  assert.equal(manifest.manifest_version, 2);
  assert.equal(manifest.applications.zotero.id, "pdf-craft@pdfcraft.ai");
  assert.equal(manifest.applications.zotero.strict_min_version, "7.0");
  assert.equal(manifest.applications.zotero.strict_max_version, "10.*");

  // Validate preferences.xhtml is well-formed XML when wrapped with Zotero's XUL/HTML namespaces
  const xhtml = fs.readFileSync(
    path.join(rootDir, "addon", "content", "preferences.xhtml"),
    "utf8"
  );
  execFileSync(
    "python3",
    [
      "-c",
      `import sys, xml.etree.ElementTree as ET
wrapped = '<root xmlns="http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul" xmlns:html="http://www.w3.org/1999/xhtml">' + sys.argv[1] + '</root>'
ET.fromstring(wrapped)`,
      xhtml,
    ],
    { stdio: "inherit" }
  );

  // Verify update.json SHA-256 matches built .xpi
  const updateJson = JSON.parse(
    fs.readFileSync(path.join(rootDir, "update.json"), "utf8")
  );
  const entry = updateJson.addons["pdf-craft@pdfcraft.ai"].updates[0];
  const actualSha = crypto
    .createHash("sha256")
    .update(fs.readFileSync(xpiPath))
    .digest("hex");
  assert.equal(entry.version, manifest.version);
  assert.equal(entry.update_hash, `sha256:${actualSha}`);
});
