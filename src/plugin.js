/* PDF Craft Zotero 7-10 Plugin Controller */

const PDF_CRAFT_PLUGIN_ID = "pdf-craft@pdfcraft.ai";
const PDF_CRAFT_PREF_PREFIX = "extensions.pdfcraft.";
const PDF_CRAFT_UTM =
  "utm_source=zotero_plugin&utm_medium=plugin&utm_campaign=zotero-pdf-craft";
const PDF_CRAFT_API_KEYS_URL = `https://pdfcraft.ai/workspace/api-keys?${PDF_CRAFT_UTM}`;
const PDF_CRAFT_RECHARGE_URL = `https://pdfcraft.ai/recharge?${PDF_CRAFT_UTM}`;
const PDF_CRAFT_HOMEPAGE_URL = `https://pdfcraft.ai/?${PDF_CRAFT_UTM}`;

const PDF_CRAFT_ACTIONS = Object.freeze([
  {
    id: "translate-pdf",
    l10nID: "pdfcraft-menu-translate-pdf",
    fallbackLabel: "Translate PDF (Keep Layout)",
    outputFormat: "pdf",
    translate: true,
    renderingMode: "replace",
  },
  {
    id: "bilingual-epub",
    l10nID: "pdfcraft-menu-bilingual-epub",
    fallbackLabel: "Translate PDF to Bilingual EPUB",
    outputFormat: "epub",
    translate: true,
    renderingMode: null, // read from pref
  },
  {
    id: "ocr-epub",
    l10nID: "pdfcraft-menu-ocr-epub",
    fallbackLabel: "OCR Scanned PDF to EPUB",
    outputFormat: "epub",
    translate: false,
    renderingMode: "",
  },
  {
    id: "to-markdown",
    l10nID: "pdfcraft-menu-to-markdown",
    fallbackLabel: "Convert PDF to Markdown (ZIP)",
    outputFormat: "markdown",
    translate: false,
    renderingMode: "",
  },
]);

function sanitizeFilenameBase(name) {
  const cleaned = String(name || "document")
    .replace(/\.pdf$/i, "")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || "document").slice(0, 120);
}

function getOutputExtension(outputFormat) {
  if (outputFormat === "pdf") return "pdf";
  if (outputFormat === "epub") return "epub";
  return "zip";
}

function buildOutputTitle(sourceName, action, targetLanguage) {
  const base = sanitizeFilenameBase(sourceName);
  if (action.id === "translate-pdf") {
    return `${base} [PDF Craft ${targetLanguage}]`;
  }
  if (action.id === "bilingual-epub") {
    return `${base} [PDF Craft ${targetLanguage} EPUB]`;
  }
  if (action.id === "ocr-epub") {
    return `${base} [PDF Craft OCR EPUB]`;
  }
  return `${base} [PDF Craft Markdown]`;
}

function createPdfCraftController() {
  return {
    id: PDF_CRAFT_PLUGIN_ID,
    version: "1.0.0",
    rootURI: "",
    initialized: false,
    prefPaneID: null,
    registeredMenuIDs: [],
    legacyElementIDs: [],
    useNativeMenuManager: false,

    log(msg) {
      if (typeof Zotero !== "undefined" && Zotero.debug) {
        Zotero.debug(`[PDF Craft] ${msg}`);
      }
    },

    getPref(key, fallback = "") {
      try {
        const val = Zotero.Prefs.get(PDF_CRAFT_PREF_PREFIX + key, true);
        return val === undefined || val === null ? fallback : val;
      } catch {
        return fallback;
      }
    },

    setPref(key, value) {
      Zotero.Prefs.set(PDF_CRAFT_PREF_PREFIX + key, value, true);
    },

    getConfig() {
      return {
        apiKey: String(this.getPref("apiKey", "")).trim(),
        apiBaseUrl: normalizeApiBaseUrl(
          this.getPref("apiBaseUrl", PDF_CRAFT_DEFAULT_API_BASE_URL)
        ),
        targetLanguage: String(this.getPref("targetLanguage", "zh-CN")).trim(),
        bilingualMode: String(
          this.getPref("bilingualMode", "bilingual")
        ).trim(),
        refinement: String(
          this.getPref("refinement", "refinement_with_footnotes")
        ).trim(),
        translationPrompt: String(this.getPref("translationPrompt", "")).trim(),
      };
    },

    createClient(overrideConfig = null) {
      const cfg = overrideConfig || this.getConfig();
      return new PdfCraftClient({
        apiKey: cfg.apiKey,
        apiBaseUrl: cfg.apiBaseUrl,
      });
    },

    openUrl(url) {
      try {
        Zotero.launchURL(url);
      } catch (err) {
        this.log(`Failed to open URL ${url}: ${err}`);
      }
    },

    openPreferences(win = null) {
      const targetWin = win || Zotero.getMainWindow();
      try {
        if (targetWin && typeof targetWin.openPreferences === "function") {
          targetWin.openPreferences(this.prefPaneID || "pdfcraft-prefpane");
          return;
        }
      } catch (err) {
        this.log(`openPreferences failed, trying fallback: ${err}`);
      }
      try {
        if (Zotero.Utilities?.Internal?.openPreferences) {
          Zotero.Utilities.Internal.openPreferences(
            this.prefPaneID || "pdfcraft-prefpane"
          );
        }
      } catch (err) {
        this.log(`Fallback openPreferences failed: ${err}`);
      }
    },

    async startup({ id, version, rootURI }) {
      if (this.initialized) return;
      this.id = id || PDF_CRAFT_PLUGIN_ID;
      this.version = version || "1.0.0";
      this.rootURI = rootURI || "";
      this.initialized = true;

      // Expose controller on Zotero global so preferences pane can interact with it cleanly
      Zotero.PdfCraft = this;

      // Register Preferences Pane (Zotero 7-10)
      try {
        this.prefPaneID = await Zotero.PreferencePanes.register({
          pluginID: this.id,
          id: "pdfcraft-prefpane",
          label: "PDF Craft",
          image: this.rootURI + "content/icons/icon-48.png",
          src: this.rootURI + "content/preferences.xhtml",
          scripts: [this.rootURI + "content/preferences.js"],
          helpURL: PDF_CRAFT_HOMEPAGE_URL,
        });
      } catch (err) {
        this.log(`Failed to register preference pane: ${err}`);
      }

      this.useNativeMenuManager = Boolean(
        Zotero.MenuManager &&
          typeof Zotero.MenuManager.registerMenu === "function"
      );

      this.addToAllWindows();

      if (this.useNativeMenuManager) {
        this.registerNativeMenus();
      }
    },

    registerNativeMenus() {
      const itemSubmenus = [
        ...PDF_CRAFT_ACTIONS.map((action) => ({
          menuType: "menuitem",
          l10nID: action.l10nID,
          onCommand: () => {
            this.runActionOnSelectedItems(action).catch((err) => {
              this.log(`Action ${action.id} error: ${err}`);
            });
          },
        })),
        { menuType: "separator" },
        {
          menuType: "menuitem",
          l10nID: "pdfcraft-menu-settings",
          onCommand: () => this.openPreferences(),
        },
        {
          menuType: "menuitem",
          l10nID: "pdfcraft-menu-get-api-key",
          onCommand: () => this.openUrl(PDF_CRAFT_API_KEYS_URL),
        },
      ];

      try {
        const itemMenuID = Zotero.MenuManager.registerMenu({
          menuID: "pdfcraft-item-context-menu",
          pluginID: this.id,
          target: "main/library/item",
          menus: [
            {
              menuType: "submenu",
              l10nID: "pdfcraft-menu-root",
              menus: itemSubmenus,
            },
          ],
        });
        if (itemMenuID) {
          this.registeredMenuIDs.push(itemMenuID);
        }
      } catch (err) {
        this.log(`MenuManager item menu failed, falling back to DOM: ${err}`);
        this.useNativeMenuManager = false;
        this.addLegacyMenusToAllWindows();
        return;
      }

      try {
        const toolsMenuID = Zotero.MenuManager.registerMenu({
          menuID: "pdfcraft-tools-menu",
          pluginID: this.id,
          target: "main/menubar/tools",
          menus: [
            {
              menuType: "menuitem",
              l10nID: "pdfcraft-menu-tools-settings",
              onCommand: () => this.openPreferences(),
            },
          ],
        });
        if (toolsMenuID) {
          this.registeredMenuIDs.push(toolsMenuID);
        }
      } catch (err) {
        this.log(`MenuManager tools menu failed: ${err}`);
      }
    },

    addToWindow(window) {
      if (!window || !window.document) return;
      try {
        window.MozXULElement?.insertFTLIfNeeded("pdf-craft.ftl");
      } catch (err) {
        this.log(`insertFTLIfNeeded failed: ${err}`);
      }

      if (!this.useNativeMenuManager) {
        this.addLegacyMenusToWindow(window);
      }
    },

    addLegacyMenusToAllWindows() {
      for (const win of Zotero.getMainWindows()) {
        if (win.ZoteroPane) {
          this.addLegacyMenusToWindow(win);
        }
      }
    },

    addLegacyMenusToWindow(window) {
      const doc = window.document;
      if (!doc) return;

      const itemPopup = doc.getElementById("zotero-itemmenu");
      if (itemPopup && !doc.getElementById("pdfcraft-legacy-item-menu")) {
        const menu = doc.createXULElement("menu");
        menu.id = "pdfcraft-legacy-item-menu";
        menu.setAttribute("label", "PDF Craft");
        menu.setAttribute("data-l10n-id", "pdfcraft-menu-root");

        const subpopup = doc.createXULElement("menupopup");
        subpopup.id = "pdfcraft-legacy-item-menupopup";

        for (const action of PDF_CRAFT_ACTIONS) {
          const item = doc.createXULElement("menuitem");
          item.id = `pdfcraft-legacy-${action.id}`;
          item.setAttribute("label", action.fallbackLabel);
          item.setAttribute("data-l10n-id", action.l10nID);
          item.addEventListener("command", () => {
            this.runActionOnSelectedItems(action, window).catch((err) => {
              this.log(`Legacy action ${action.id} error: ${err}`);
            });
          });
          subpopup.appendChild(item);
        }

        const sep = doc.createXULElement("menuseparator");
        subpopup.appendChild(sep);

        const settingsItem = doc.createXULElement("menuitem");
        settingsItem.id = "pdfcraft-legacy-settings";
        settingsItem.setAttribute("label", "PDF Craft Settings...");
        settingsItem.setAttribute("data-l10n-id", "pdfcraft-menu-settings");
        settingsItem.addEventListener("command", () =>
          this.openPreferences(window)
        );
        subpopup.appendChild(settingsItem);

        const apiKeyItem = doc.createXULElement("menuitem");
        apiKeyItem.id = "pdfcraft-legacy-apikey";
        apiKeyItem.setAttribute("label", "Get Free API Key (pdfcraft.ai)");
        apiKeyItem.setAttribute("data-l10n-id", "pdfcraft-menu-get-api-key");
        apiKeyItem.addEventListener("command", () =>
          this.openUrl(PDF_CRAFT_API_KEYS_URL)
        );
        subpopup.appendChild(apiKeyItem);

        menu.appendChild(subpopup);
        itemPopup.appendChild(menu);
        this.rememberLegacyElement(menu.id);
      }

      const toolsPopup = doc.getElementById("menu_ToolsPopup");
      if (toolsPopup && !doc.getElementById("pdfcraft-legacy-tools-item")) {
        const toolsItem = doc.createXULElement("menuitem");
        toolsItem.id = "pdfcraft-legacy-tools-item";
        toolsItem.setAttribute("label", "PDF Craft Settings...");
        toolsItem.setAttribute("data-l10n-id", "pdfcraft-menu-tools-settings");
        toolsItem.addEventListener("command", () =>
          this.openPreferences(window)
        );
        toolsPopup.appendChild(toolsItem);
        this.rememberLegacyElement(toolsItem.id);
      }
    },

    rememberLegacyElement(id) {
      if (id && !this.legacyElementIDs.includes(id)) {
        this.legacyElementIDs.push(id);
      }
    },

    addToAllWindows() {
      for (const win of Zotero.getMainWindows()) {
        if (win.ZoteroPane) {
          this.addToWindow(win);
        }
      }
    },

    removeFromWindow(window) {
      const doc = window?.document;
      if (!doc) return;
      for (const id of this.legacyElementIDs) {
        doc.getElementById(id)?.remove();
      }
      doc.querySelector('link[href="pdf-craft.ftl"]')?.remove();
    },

    removeFromAllWindows() {
      for (const win of Zotero.getMainWindows()) {
        if (win.ZoteroPane) {
          this.removeFromWindow(win);
        }
      }
    },

    shutdown() {
      if (Zotero.MenuManager && this.registeredMenuIDs.length > 0) {
        for (const menuID of this.registeredMenuIDs) {
          try {
            Zotero.MenuManager.unregisterMenu(menuID);
          } catch (err) {
            this.log(`unregisterMenu ${menuID} failed: ${err}`);
          }
        }
        this.registeredMenuIDs = [];
      }

      this.removeFromAllWindows();
      this.legacyElementIDs = [];

      if (this.prefPaneID && Zotero.PreferencePanes?.unregister) {
        try {
          Zotero.PreferencePanes.unregister(this.prefPaneID);
        } catch (err) {
          this.log(`PreferencePanes.unregister failed: ${err}`);
        }
        this.prefPaneID = null;
      }

      if (Zotero.PdfCraft === this) {
        delete Zotero.PdfCraft;
      }
      this.initialized = false;
    },

    async collectPdfTargets(selectedItems) {
      const targets = [];
      const seenAttachmentIDs = new Set();

      for (const item of selectedItems) {
        if (!item) continue;

        if (item.isAttachment && item.isAttachment()) {
          const ct = item.attachmentContentType || "";
          if (ct === "application/pdf") {
            if (!seenAttachmentIDs.has(item.id)) {
              seenAttachmentIDs.add(item.id);
              const parentItem = item.parentID
                ? await Zotero.Items.getAsync(item.parentID)
                : null;
              targets.push({ attachment: item, parentItem });
            }
          }
          continue;
        }

        if (item.isRegularItem && item.isRegularItem()) {
          let chosen = null;
          if (typeof item.getBestAttachment === "function") {
            const best = await item.getBestAttachment();
            if (best && best.attachmentContentType === "application/pdf") {
              chosen = best;
            }
          }
          if (!chosen && typeof item.getAttachments === "function") {
            const attIDs = item.getAttachments();
            for (const attID of attIDs) {
              const att = await Zotero.Items.getAsync(attID);
              if (att && att.attachmentContentType === "application/pdf") {
                chosen = att;
                break;
              }
            }
          }
          if (chosen && !seenAttachmentIDs.has(chosen.id)) {
            seenAttachmentIDs.add(chosen.id);
            targets.push({ attachment: chosen, parentItem: item });
          }
        }
      }

      return targets;
    },

    async readFileBytes(filePath) {
      if (typeof IOUtils !== "undefined" && IOUtils.read) {
        return await IOUtils.read(filePath);
      }
      const binaryStr = await Zotero.File.getBinaryContentsAsync(filePath);
      const out = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i += 1) {
        out[i] = binaryStr.charCodeAt(i) & 0xff;
      }
      return out;
    },

    async writeTempFile(filename, bytes) {
      const tempDir = Zotero.getTempDirectory().path;
      const tempPath = PathUtils.join(tempDir, filename);
      await IOUtils.write(tempPath, bytes);
      return tempPath;
    },

    showNotice(headline, message, { isError = false, timeoutMs = 6000 } = {}) {
      try {
        const win = new Zotero.ProgressWindow();
        win.changeHeadline(headline);
        const icon = isError
          ? "chrome://zotero/skin/cross.png"
          : this.rootURI + "content/icons/icon-48.png";
        new win.ItemProgress(icon, message);
        win.show();
        win.startCloseTimer(timeoutMs);
      } catch (err) {
        this.log(`Notice failed (${headline}: ${message}): ${err}`);
      }
    },

    async runActionOnSelectedItems(action, win = null) {
      const targetWin = win || Zotero.getMainWindow();
      const pane = targetWin?.ZoteroPane;
      if (!pane) return;

      const config = this.getConfig();
      if (!config.apiKey) {
        this.showNotice(
          "PDF Craft",
          "Please add your PDF Craft API key in Settings > PDF Craft first.",
          { isError: true, timeoutMs: 8000 }
        );
        this.openPreferences(targetWin);
        return;
      }

      const selectedItems = pane.getSelectedItems();
      const targets = await this.collectPdfTargets(selectedItems);
      if (targets.length === 0) {
        this.showNotice(
          "PDF Craft",
          "No PDF attachment found in the selected Zotero item(s).",
          { isError: true, timeoutMs: 5000 }
        );
        return;
      }

      const client = this.createClient(config);
      const progressWin = new Zotero.ProgressWindow({ closeOnClick: false });
      progressWin.changeHeadline(`PDF Craft: ${action.fallbackLabel}`);
      progressWin.show();

      let succeeded = 0;
      let failed = 0;

      for (const { attachment, parentItem } of targets) {
        const displayName =
          parentItem?.getField?.("title") ||
          attachment.getField("title") ||
          "document.pdf";
        const itemProgress = new progressWin.ItemProgress(
          this.rootURI + "content/icons/icon-48.png",
          `${displayName}: Preparing...`
        );

        let tempPath = "";
        try {
          const pdfPath = await attachment.getFilePathAsync();
          if (!pdfPath) {
            throw new Error(
              "PDF file is not downloaded locally yet. Open it once in Zotero to sync it first."
            );
          }

          const fileBytes = await this.readFileBytes(pdfPath);
          const inputFilename = `${sanitizeFilenameBase(displayName)}.pdf`;

          const targetLanguage = action.translate ? config.targetLanguage : "";
          const renderingMode = action.translate
            ? action.renderingMode || config.bilingualMode
            : "";

          const result = await client.runTransform({
            inputFormat: "pdf",
            inputFilename,
            fileBytes,
            outputFormat: action.outputFormat,
            targetLanguage,
            renderingMode,
            refinement: config.refinement,
            translationPrompt: action.translate ? config.translationPrompt : "",
            onProgress: (info) => {
              itemProgress.setProgress(info.percent || 10);
              let statusText = "Processing...";
              if (info.phase === "creating") statusText = "Creating task...";
              else if (info.phase === "uploading") statusText = "Uploading PDF...";
              else if (info.phase === "launching") statusText = "Starting conversion...";
              else if (info.phase === "queued") statusText = "Queued on PDF Craft...";
              else if (info.phase === "running") {
                if (info.totalPages > 0) {
                  statusText = `Processing pages (${info.completedPages}/${info.totalPages})...`;
                } else if (info.totalWords > 0) {
                  statusText = `Translating (${info.completedWords}/${info.totalWords} words)...`;
                } else if (info.stage) {
                  statusText = `Running (${info.stage})...`;
                }
              } else if (info.phase === "downloading") {
                statusText = "Downloading result...";
              } else if (info.phase === "done") {
                statusText = "Importing into Zotero...";
              }
              itemProgress.setText(`${displayName}: ${statusText}`);
            },
          });

          const ext = getOutputExtension(action.outputFormat);
          const outputTitle = buildOutputTitle(
            displayName,
            action,
            targetLanguage
          );
          const safeOutFile = `${sanitizeFilenameBase(outputTitle)}-${Date.now()}.${ext}`;
          tempPath = await this.writeTempFile(safeOutFile, result.bytes);

          const importOptions = {
            file: tempPath,
            libraryID: parentItem ? parentItem.libraryID : attachment.libraryID,
            title: outputTitle,
          };
          if (parentItem) {
            importOptions.parentItemID = parentItem.id;
          }

          await Zotero.Attachments.importFromFile(importOptions);

          itemProgress.setProgress(100);
          itemProgress.setIcon("chrome://zotero/skin/tick.png");
          itemProgress.setText(`${displayName}: Saved to Zotero!`);
          succeeded += 1;
        } catch (err) {
          failed += 1;
          itemProgress.setError();
          let errMsg = err?.message || String(err);
          if (err?.isAuthError) {
            errMsg = "Invalid API key. Check Settings > PDF Craft.";
          } else if (err?.isInsufficientCredits) {
            errMsg =
              "Insufficient PDF Craft credits. Visit pdfcraft.ai/recharge to top up.";
          } else if (err?.isConcurrencyLimit) {
            errMsg =
              "Too many active tasks on PDF Craft (max 3). Wait a moment and retry.";
          }
          itemProgress.setText(`${displayName}: ${errMsg}`);
          this.log(`Transform failed for "${displayName}": ${err}`);

          if (err?.isInsufficientCredits) {
            this.openUrl(PDF_CRAFT_RECHARGE_URL);
          }
        } finally {
          if (tempPath && typeof IOUtils !== "undefined" && IOUtils.remove) {
            try {
              await IOUtils.remove(tempPath, { ignoreAbsent: true });
            } catch {
              // Ignore temp cleanup failure
            }
          }
        }
      }

      progressWin.changeHeadline(
        failed === 0
          ? `PDF Craft: Completed (${succeeded})`
          : `PDF Craft: ${succeeded} succeeded, ${failed} failed`
      );
      progressWin.startCloseTimer(failed === 0 ? 5000 : 12000);
    },
  };
}
