import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

test("bundled bootstrap.js runs startup/shutdown cleanly with Zotero 8-10 MenuManager", async () => {
  const bootstrapCode = fs.readFileSync(
    path.join(rootDir, "build", "xpi-stage", "bootstrap.js"),
    "utf8"
  );

  const registeredMenus = [];
  const unregisteredMenus = [];
  let registeredPrefPane = null;
  let unregisteredPrefPane = null;
  const ftlInserted = [];

  const mockWindow = {
    ZoteroPane: {},
    MozXULElement: {
      insertFTLIfNeeded: (file) => ftlInserted.push(file),
    },
    document: {
      getElementById: () => null,
      querySelector: () => ({ remove() {} }),
    },
  };

  const sandbox = {
    URL,
    setTimeout,
    Zotero: {
      debug: () => {},
      Prefs: { get: () => "", set: () => {} },
      getMainWindows: () => [mockWindow],
      getMainWindow: () => mockWindow,
      PreferencePanes: {
        register: async (opts) => {
          registeredPrefPane = opts;
          return opts.id;
        },
        unregister: (id) => {
          unregisteredPrefPane = id;
        },
      },
      MenuManager: {
        registerMenu: (opts) => {
          registeredMenus.push(opts);
          return opts.menuID;
        },
        unregisterMenu: (id) => {
          unregisteredMenus.push(id);
          return true;
        },
      },
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(bootstrapCode, sandbox);

  await sandbox.startup({
    id: "pdf-craft@pdfcraft.ai",
    version: "1.0.0",
    rootURI: "jar:file:///mock/zotero-pdf-craft.xpi!/",
  });

  assert.equal(registeredPrefPane.id, "pdfcraft-prefpane");
  assert.equal(registeredMenus.length, 2);
  assert.equal(registeredMenus[0].target, "main/library/item");
  assert.equal(registeredMenus[1].target, "main/menubar/tools");
  assert.deepEqual(ftlInserted, ["pdf-craft.ftl"]);
  assert.ok(sandbox.Zotero.PdfCraft);

  sandbox.shutdown();
  assert.deepEqual(unregisteredMenus, [
    "pdfcraft-item-context-menu",
    "pdfcraft-tools-menu",
  ]);
  assert.equal(unregisteredPrefPane, "pdfcraft-prefpane");
  assert.equal(sandbox.Zotero.PdfCraft, undefined);
});

test("bundled bootstrap.js falls back cleanly to Zotero 7.0 DOM menus when MenuManager is absent", async () => {
  const bootstrapCode = fs.readFileSync(
    path.join(rootDir, "build", "xpi-stage", "bootstrap.js"),
    "utf8"
  );

  const elementsById = new Map();
  const makeNode = (tag) => {
    const node = {
      tag,
      id: "",
      attrs: {},
      children: [],
      listeners: {},
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      addEventListener(ev, fn) {
        this.listeners[ev] = fn;
      },
      appendChild(child) {
        this.children.push(child);
        if (child.id) elementsById.set(child.id, child);
      },
      remove() {
        if (this.id) elementsById.delete(this.id);
      },
    };
    return node;
  };

  const itemPopup = makeNode("menupopup");
  itemPopup.id = "zotero-itemmenu";
  elementsById.set("zotero-itemmenu", itemPopup);

  const toolsPopup = makeNode("menupopup");
  toolsPopup.id = "menu_ToolsPopup";
  elementsById.set("menu_ToolsPopup", toolsPopup);

  const mockWindow = {
    ZoteroPane: {},
    MozXULElement: { insertFTLIfNeeded: () => {} },
    document: {
      createXULElement: (tag) => makeNode(tag),
      getElementById: (id) => elementsById.get(id) || null,
      querySelector: () => ({ remove() {} }),
    },
  };

  const sandbox = {
    URL,
    setTimeout,
    Zotero: {
      debug: () => {},
      Prefs: { get: () => "", set: () => {} },
      getMainWindows: () => [mockWindow],
      getMainWindow: () => mockWindow,
      PreferencePanes: {
        register: async (opts) => opts.id,
        unregister: () => {},
      },
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(bootstrapCode, sandbox);

  await sandbox.startup({
    id: "pdf-craft@pdfcraft.ai",
    version: "1.0.0",
    rootURI: "jar:file:///mock/zotero-pdf-craft.xpi!/",
  });

  assert.equal(itemPopup.children.length, 1);
  assert.equal(itemPopup.children[0].id, "pdfcraft-legacy-item-menu");
  assert.equal(toolsPopup.children.length, 1);
  assert.equal(toolsPopup.children[0].id, "pdfcraft-legacy-tools-item");

  sandbox.shutdown();
  assert.equal(elementsById.has("pdfcraft-legacy-item-menu"), false);
  assert.equal(elementsById.has("pdfcraft-legacy-tools-item"), false);
});
