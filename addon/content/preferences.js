/* PDF Craft Preferences Pane Script (Zotero 7-10) */

(function () {
  const PREF_PREFIX = "extensions.pdfcraft.";
  const DEFAULT_BASE_URL = "https://api.pdfcraft.ai/v1/pcc-api";
  const API_KEYS_URL =
    "https://pdfcraft.ai/workspace/api-keys?utm_source=zotero_plugin&utm_medium=plugin&utm_campaign=zotero-pdf-craft";

  const LANGUAGES = [
    { code: "zh-CN", label: "Chinese (Simplified) / 简体中文" },
    { code: "en", label: "English" },
    { code: "ja", label: "Japanese / 日本語" },
    { code: "ko", label: "Korean / 한국어" },
    { code: "de", label: "German / Deutsch" },
    { code: "es", label: "Spanish / Español" },
    { code: "fr", label: "French / Français" },
    { code: "it", label: "Italian / Italiano" },
    { code: "pt", label: "Portuguese / Português" },
    { code: "ru", label: "Russian / Русский" },
    { code: "ar", label: "Arabic / العربية" },
    { code: "hi", label: "Hindi / हिन्दी" },
    { code: "nl", label: "Dutch / Nederlands" },
    { code: "pl", label: "Polish / Polski" },
    { code: "tr", label: "Turkish / Türkçe" },
    { code: "vi", label: "Vietnamese / Tiếng Việt" },
    { code: "th", label: "Thai / ไทย" },
    { code: "id", label: "Indonesian / Bahasa Indonesia" },
    { code: "sv", label: "Swedish / Svenska" },
    { code: "da", label: "Danish / Dansk" },
    { code: "no", label: "Norwegian / Norsk" },
    { code: "fi", label: "Finnish / Suomi" },
  ];

  function getPref(key, fallback) {
    try {
      const val = Zotero.Prefs.get(PREF_PREFIX + key, true);
      return val === undefined || val === null ? fallback : val;
    } catch {
      return fallback;
    }
  }

  function setPref(key, value) {
    Zotero.Prefs.set(PREF_PREFIX + key, value, true);
  }

  const PdfCraftPrefs = {
    _initialized: false,

    init(win) {
      const doc = (win || window).document;
      const pane = doc.getElementById("pdfcraft-prefpane");
      if (!pane || pane.dataset.pdfcraftBound === "1") {
        return;
      }
      pane.dataset.pdfcraftBound = "1";
      this._initialized = true;

      const apiKeyInput = doc.getElementById("pdfcraft-pref-apikey");
      const toggleKeyBtn = doc.getElementById("pdfcraft-pref-toggle-key");
      const testKeyBtn = doc.getElementById("pdfcraft-pref-test-key");
      const getKeyBtn = doc.getElementById("pdfcraft-pref-get-key");
      const statusSpan = doc.getElementById("pdfcraft-pref-status");
      const langSelect = doc.getElementById("pdfcraft-pref-lang");
      const modeSelect = doc.getElementById("pdfcraft-pref-bilingual-mode");
      const refinementCheckbox = doc.getElementById("pdfcraft-pref-refinement");
      const promptTextarea = doc.getElementById("pdfcraft-pref-prompt");
      const baseUrlInput = doc.getElementById("pdfcraft-pref-baseurl");

      // Populate languages
      if (langSelect && langSelect.options.length === 0) {
        for (const lang of LANGUAGES) {
          const opt = doc.createElementNS(
            "http://www.w3.org/1999/xhtml",
            "option"
          );
          opt.value = lang.code;
          opt.textContent = lang.label;
          langSelect.appendChild(opt);
        }
      }

      // Load current values from Zotero.Prefs
      apiKeyInput.value = String(getPref("apiKey", "") || "");
      langSelect.value = String(getPref("targetLanguage", "zh-CN") || "zh-CN");
      modeSelect.value = String(
        getPref("bilingualMode", "bilingual") || "bilingual"
      );
      refinementCheckbox.checked =
        String(getPref("refinement", "refinement_with_footnotes")) !==
        "disabled";
      promptTextarea.value = String(getPref("translationPrompt", "") || "");
      baseUrlInput.value = String(
        getPref("apiBaseUrl", DEFAULT_BASE_URL) || DEFAULT_BASE_URL
      );

      // Save listeners
      apiKeyInput.addEventListener("input", () => {
        setPref("apiKey", apiKeyInput.value.trim());
        statusSpan.textContent = "";
      });
      langSelect.addEventListener("change", () => {
        setPref("targetLanguage", langSelect.value);
      });
      modeSelect.addEventListener("change", () => {
        setPref("bilingualMode", modeSelect.value);
      });
      refinementCheckbox.addEventListener("change", () => {
        setPref(
          "refinement",
          refinementCheckbox.checked ? "refinement_with_footnotes" : "disabled"
        );
      });
      promptTextarea.addEventListener("input", () => {
        setPref("translationPrompt", promptTextarea.value);
      });
      baseUrlInput.addEventListener("change", () => {
        const cleaned = baseUrlInput.value.trim() || DEFAULT_BASE_URL;
        baseUrlInput.value = cleaned;
        setPref("apiBaseUrl", cleaned);
      });

      toggleKeyBtn.addEventListener("click", () => {
        const isPassword = apiKeyInput.type === "password";
        apiKeyInput.type = isPassword ? "text" : "password";
        toggleKeyBtn.textContent = isPassword ? "Hide" : "Show";
      });

      getKeyBtn.addEventListener("click", () => {
        Zotero.launchURL(API_KEYS_URL);
      });

      testKeyBtn.addEventListener("click", async () => {
        const key = apiKeyInput.value.trim();
        if (!key) {
          statusSpan.textContent = "Please enter an API key first.";
          return;
        }
        statusSpan.textContent = "Checking API key...";
        testKeyBtn.disabled = true;
        try {
          if (Zotero.PdfCraft && typeof Zotero.PdfCraft.createClient === "function") {
            const client = Zotero.PdfCraft.createClient({
              apiKey: key,
              apiBaseUrl: baseUrlInput.value.trim() || DEFAULT_BASE_URL,
            });
            await client.testConnection();
            statusSpan.textContent = "API key verified!";
          } else {
            statusSpan.textContent = "Plugin not active yet. Reload Zotero and retry.";
          }
        } catch (err) {
          if (err && err.isAuthError) {
            statusSpan.textContent = "Invalid API key (401/403).";
          } else {
            statusSpan.textContent = `Connection failed: ${err?.message || err}`;
          }
        } finally {
          testKeyBtn.disabled = false;
        }
      });
    },
  };

  window.PdfCraftPrefs = PdfCraftPrefs;
  // Also attempt immediate init in case the pane is already in the DOM
  if (document.readyState === "complete" || document.readyState === "interactive") {
    PdfCraftPrefs.init(window);
  } else {
    window.addEventListener("DOMContentLoaded", () => PdfCraftPrefs.init(window), {
      once: true,
    });
  }
})();
