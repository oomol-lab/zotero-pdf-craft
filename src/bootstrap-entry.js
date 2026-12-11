/* Zotero 7-10 Bootstrap Lifecycle Entrypoint */

var pdfCraftController;

function install() {
  // No-op; defaults loaded from prefs.js
}

async function startup({ id, version, rootURI }) {
  pdfCraftController = createPdfCraftController();
  await pdfCraftController.startup({ id, version, rootURI });
}

function onMainWindowLoad({ window }) {
  if (pdfCraftController) {
    pdfCraftController.addToWindow(window);
  }
}

function onMainWindowUnload({ window }) {
  if (pdfCraftController) {
    pdfCraftController.removeFromWindow(window);
  }
}

function shutdown() {
  if (pdfCraftController) {
    pdfCraftController.shutdown();
    pdfCraftController = undefined;
  }
}

function uninstall() {
  // Clean uninstall
}
