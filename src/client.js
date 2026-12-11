/* PDF Craft API Client (shared between Zotero runtime and Node.js unit tests) */

const PDF_CRAFT_DEFAULT_API_BASE_URL = "https://api.pdfcraft.ai/v1/pcc-api";

const PDF_CRAFT_SUPPORTED_LANGUAGES = Object.freeze([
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
]);

const PDF_CRAFT_LANGUAGE_CODES = new Set(
  PDF_CRAFT_SUPPORTED_LANGUAGES.map((item) => item.code)
);

const PDF_CRAFT_OUTPUT_FORMATS = new Set(["pdf", "epub", "markdown"]);
const PDF_CRAFT_RENDERING_MODES = new Set([
  "replace",
  "bilingual",
  "bilingual-inline",
]);
const PDF_CRAFT_REFINEMENT_MODES = new Set([
  "disabled",
  "refinement_with_footnotes",
]);
const PDF_CRAFT_RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);

class PdfCraftApiError extends Error {
  constructor(message, { status = 0, code = "", details = null } = {}) {
    super(message);
    this.name = "PdfCraftApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get isAuthError() {
    return (
      this.status === 401 ||
      this.status === 403 ||
      /AUTH|UNAUTHORIZED|INVALID_API_KEY/i.test(this.code)
    );
  }

  get isInsufficientCredits() {
    return (
      this.status === 402 ||
      /INSUFFICIENT|CREDIT|BALANCE|QUOTA/i.test(this.code)
    );
  }

  get isConcurrencyLimit() {
    return (
      this.status === 409 &&
      /CONCURRENCY/i.test(this.code || this.message)
    );
  }
}

function normalizeApiBaseUrl(baseUrl) {
  const raw = String(baseUrl || PDF_CRAFT_DEFAULT_API_BASE_URL).trim();
  if (!raw) return PDF_CRAFT_DEFAULT_API_BASE_URL;
  return raw.replace(/\/+$/, "");
}

function buildLaunchPayload({
  inputFormat = "pdf",
  outputFormat = "pdf",
  targetLanguage = "",
  renderingMode = "",
  refinement = "refinement_with_footnotes",
  translationPrompt = "",
}) {
  if (inputFormat !== "pdf" && inputFormat !== "epub") {
    throw new PdfCraftApiError(`Unsupported input_format: ${inputFormat}`);
  }
  if (!PDF_CRAFT_OUTPUT_FORMATS.has(outputFormat)) {
    throw new PdfCraftApiError(`Unsupported output_format: ${outputFormat}`);
  }

  const lang = String(targetLanguage || "").trim();
  if (lang && !PDF_CRAFT_LANGUAGE_CODES.has(lang)) {
    throw new PdfCraftApiError(`Unsupported target_language: ${lang}`);
  }

  if (inputFormat === "epub") {
    if (outputFormat !== "epub") {
      throw new PdfCraftApiError(
        "EPUB input only supports output_format='epub'."
      );
    }
    if (!lang) {
      throw new PdfCraftApiError(
        "EPUB translation requires a target_language."
      );
    }
  }

  if (outputFormat === "pdf" && !lang) {
    throw new PdfCraftApiError(
      "PDF layout-preserving translation requires a target_language."
    );
  }

  const payload = {
    output_format: outputFormat,
  };

  if (inputFormat === "pdf") {
    const safeRefinement = PDF_CRAFT_REFINEMENT_MODES.has(refinement)
      ? refinement
      : "refinement_with_footnotes";
    payload.refinement = safeRefinement;
  }

  if (lang) {
    payload.target_language = lang;
    let mode = String(renderingMode || "").trim();
    if (outputFormat === "pdf") {
      mode = "replace";
    } else if (!PDF_CRAFT_RENDERING_MODES.has(mode)) {
      mode = "bilingual";
    }
    payload.rendering_mode = mode;

    const prompt = String(translationPrompt || "").trim();
    if (prompt) {
      payload.translation_prompt = prompt;
    }
  }

  return payload;
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseJsonSafe(text) {
  if (!text || typeof text !== "string") return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function extractApiError(status, bodyText) {
  const parsed = parseJsonSafe(bodyText);
  const code =
    parsed?.error?.code ||
    parsed?.code ||
    (status === 401 ? "UNAUTHORIZED" : "");
  const message =
    parsed?.error?.message ||
    parsed?.message ||
    parsed?.detail ||
    (bodyText && bodyText.trim().slice(0, 240)) ||
    `HTTP ${status}`;
  return new PdfCraftApiError(message, {
    status,
    code: String(code || ""),
    details: parsed,
  });
}

function createZoteroHttpAdapter() {
  return async function zoteroHttpRequest({
    method,
    url,
    headers = {},
    body = undefined,
    responseType = "text",
  }) {
    const options = {
      headers,
      successCodes: false,
      noCache: true,
    };
    if (body !== undefined) {
      options.body = body;
    }
    if (responseType === "arraybuffer") {
      options.responseType = "arraybuffer";
    }
    const xhr = await Zotero.HTTP.request(method, url, options);
    const status = xhr.status || 0;
    const retryAfter = xhr.getResponseHeader
      ? xhr.getResponseHeader("Retry-After")
      : null;

    if (responseType === "arraybuffer") {
      const buf = xhr.response;
      const bytes =
        buf instanceof ArrayBuffer
          ? new Uint8Array(buf)
          : buf instanceof Uint8Array
            ? buf
            : new Uint8Array(0);
      return {
        status,
        headers: { "retry-after": retryAfter },
        bytes,
        text: "",
      };
    }

    return {
      status,
      headers: { "retry-after": retryAfter },
      text: typeof xhr.responseText === "string" ? xhr.responseText : "",
      bytes: null,
    };
  };
}

class PdfCraftClient {
  constructor({
    apiKey,
    apiBaseUrl = PDF_CRAFT_DEFAULT_API_BASE_URL,
    httpRequest = null,
    sleep = defaultSleep,
    pollIntervalMs = 3000,
    maxPollAttempts = 600,
    maxRetries = 4,
  } = {}) {
    this.apiKey = String(apiKey || "").trim();
    this.apiBaseUrl = normalizeApiBaseUrl(apiBaseUrl);
    this.httpRequest = httpRequest || createZoteroHttpAdapter();
    this.sleep = sleep;
    this.pollIntervalMs = pollIntervalMs;
    this.maxPollAttempts = maxPollAttempts;
    this.maxRetries = maxRetries;
  }

  _requireApiKey() {
    if (!this.apiKey) {
      throw new PdfCraftApiError(
        "PDF Craft API key is not configured. Open Zotero Settings > PDF Craft to add your API key.",
        { status: 401, code: "MISSING_API_KEY" }
      );
    }
  }

  async _requestJson(method, path, bodyObj = null) {
    this._requireApiKey();
    const url = `${this.apiBaseUrl}${path}`;
    const headers = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json",
    };
    let body;
    if (bodyObj !== null) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(bodyObj);
    }

    let attempt = 0;
    while (true) {
      const resp = await this.httpRequest({
        method,
        url,
        headers,
        body,
        responseType: "text",
      });

      if (resp.status >= 200 && resp.status < 300) {
        return parseJsonSafe(resp.text) || {};
      }

      if (
        PDF_CRAFT_RETRYABLE_STATUSES.has(resp.status) &&
        attempt < this.maxRetries
      ) {
        const retryAfterSec = Number(resp.headers?.["retry-after"]);
        const delayMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(retryAfterSec * 1000, 30000)
            : Math.min(1000 * Math.pow(2, attempt), 16000);
        attempt += 1;
        await this.sleep(delayMs);
        continue;
      }

      throw extractApiError(resp.status, resp.text);
    }
  }

  async createTransform({ inputFormat = "pdf", inputFilename }) {
    return this._requestJson("POST", "/transforms", {
      input_format: inputFormat,
      input_filename: inputFilename,
    });
  }

  async getUploadUrl(uuid) {
    return this._requestJson(
      "GET",
      `/transforms/${encodeURIComponent(uuid)}/upload-urls`
    );
  }

  async uploadBytes(putUrl, signedHeaders, bytes) {
    // IMPORTANT: Never send Authorization header to pre-signed object storage URLs.
    const headers = {};
    if (signedHeaders && typeof signedHeaders === "object") {
      for (const [key, value] of Object.entries(signedHeaders)) {
        if (key.toLowerCase() !== "authorization" && value != null) {
          headers[key] = String(value);
        }
      }
    }
    const resp = await this.httpRequest({
      method: "PUT",
      url: putUrl,
      headers,
      body: bytes,
      responseType: "text",
    });
    if (resp.status < 200 || resp.status >= 300) {
      throw new PdfCraftApiError(
        `Failed to upload file to storage (HTTP ${resp.status}).`,
        { status: resp.status, code: "UPLOAD_FAILED" }
      );
    }
  }

  async launchTransform(uuid, options) {
    const payload = buildLaunchPayload(options);
    return this._requestJson(
      "POST",
      `/transforms/${encodeURIComponent(uuid)}/launch`,
      payload
    );
  }

  async observeTransform(uuid) {
    return this._requestJson(
      "GET",
      `/transforms/${encodeURIComponent(uuid)}/observation`
    );
  }

  async getDownloadUrl(uuid) {
    return this._requestJson(
      "GET",
      `/transforms/${encodeURIComponent(uuid)}/download-urls`
    );
  }

  async downloadBytes(getUrl) {
    // IMPORTANT: Never send Authorization header to pre-signed download URLs.
    const resp = await this.httpRequest({
      method: "GET",
      url: getUrl,
      headers: {},
      responseType: "arraybuffer",
    });
    if (resp.status < 200 || resp.status >= 300) {
      throw new PdfCraftApiError(
        `Failed to download transformed file (HTTP ${resp.status}).`,
        { status: resp.status, code: "DOWNLOAD_FAILED" }
      );
    }
    if (!resp.bytes || resp.bytes.byteLength === 0) {
      throw new PdfCraftApiError("Downloaded output file was empty.", {
        status: resp.status,
        code: "EMPTY_DOWNLOAD",
      });
    }
    return resp.bytes;
  }

  async testConnection() {
    this._requireApiKey();
    // Lightweight authenticated probe: fetch transforms list or non-existent transform observation
    // Note: checking GET /transforms/00000000-0000-0000-0000-000000000000/observation:
    // 401/403 means invalid key; 404/400/200 means key authenticated successfully.
    const url = `${this.apiBaseUrl}/transforms/00000000-0000-0000-0000-000000000000/observation`;
    const resp = await this.httpRequest({
      method: "GET",
      url,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        Accept: "application/json",
      },
      responseType: "text",
    });
    if (resp.status === 401 || resp.status === 403) {
      throw extractApiError(resp.status, resp.text);
    }
    if (resp.status >= 500 || resp.status === 0) {
      throw extractApiError(resp.status, resp.text);
    }
    return { ok: true, status: resp.status };
  }

  async runTransform({
    inputFormat = "pdf",
    inputFilename,
    fileBytes,
    outputFormat = "pdf",
    targetLanguage = "",
    renderingMode = "",
    refinement = "refinement_with_footnotes",
    translationPrompt = "",
    onProgress = () => {},
    isCancelled = () => false,
  }) {
    this._requireApiKey();

    // Validate payload before creating remote transform
    buildLaunchPayload({
      inputFormat,
      outputFormat,
      targetLanguage,
      renderingMode,
      refinement,
      translationPrompt,
    });

    onProgress({ phase: "creating", percent: 5 });
    const created = await this.createTransform({ inputFormat, inputFilename });
    const uuid = created?.uuid;
    if (!uuid) {
      throw new PdfCraftApiError("PDF Craft API did not return a transform UUID.", {
        code: "INVALID_RESPONSE",
      });
    }

    if (isCancelled()) {
      throw new PdfCraftApiError("Cancelled by user.", { code: "CANCELLED" });
    }

    onProgress({ phase: "uploading", percent: 15, uuid });
    const uploadInfo = await this.getUploadUrl(uuid);
    if (!uploadInfo?.put_url) {
      throw new PdfCraftApiError("PDF Craft API did not return an upload URL.", {
        code: "INVALID_RESPONSE",
      });
    }
    await this.uploadBytes(uploadInfo.put_url, uploadInfo.headers, fileBytes);

    if (isCancelled()) {
      throw new PdfCraftApiError("Cancelled by user.", { code: "CANCELLED" });
    }

    onProgress({ phase: "launching", percent: 25, uuid });
    await this.launchTransform(uuid, {
      inputFormat,
      outputFormat,
      targetLanguage,
      renderingMode,
      refinement,
      translationPrompt,
    });

    let downloadUrl = "";
    for (let attempt = 0; attempt < this.maxPollAttempts; attempt += 1) {
      if (isCancelled()) {
        throw new PdfCraftApiError("Cancelled by user.", { code: "CANCELLED" });
      }

      const obs = await this.observeTransform(uuid);
      const status = obs?.status || "";
      const progress = obs?.progress || {};

      if (status === "succeeded") {
        downloadUrl = obs?.download_urls?.get_url || "";
        break;
      }

      if (status === "failed" || status === "cancelled") {
        const reason =
          obs?.error?.message ||
          obs?.error_message ||
          obs?.message ||
          `Transform ${status}.`;
        throw new PdfCraftApiError(reason, {
          code: obs?.error?.code || status.toUpperCase(),
          details: obs,
        });
      }

      let percent = 30;
      if (progress.total_pages > 0 && progress.completed_pages >= 0) {
        const ratio = Math.min(
          1,
          progress.completed_pages / progress.total_pages
        );
        percent = Math.round(30 + ratio * 60);
      } else if (progress.total_words > 0 && progress.completed_words >= 0) {
        const ratio = Math.min(
          1,
          progress.completed_words / progress.total_words
        );
        percent = Math.round(30 + ratio * 60);
      }

      onProgress({
        phase: progress.queued ? "queued" : "running",
        stage: progress.stage || "",
        completedPages: progress.completed_pages || 0,
        totalPages: progress.total_pages || 0,
        completedWords: progress.completed_words || 0,
        totalWords: progress.total_words || 0,
        percent,
        uuid,
      });

      await this.sleep(this.pollIntervalMs);
    }

    if (!downloadUrl) {
      const dlInfo = await this.getDownloadUrl(uuid);
      downloadUrl = dlInfo?.get_url || "";
    }
    if (!downloadUrl) {
      throw new PdfCraftApiError(
        "Timed out waiting for PDF Craft conversion to finish.",
        { code: "TIMEOUT" }
      );
    }

    onProgress({ phase: "downloading", percent: 95, uuid });
    const outputBytes = await this.downloadBytes(downloadUrl);
    onProgress({ phase: "done", percent: 100, uuid });

    return {
      uuid,
      bytes: outputBytes,
    };
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    PDF_CRAFT_DEFAULT_API_BASE_URL,
    PDF_CRAFT_SUPPORTED_LANGUAGES,
    PdfCraftApiError,
    PdfCraftClient,
    buildLaunchPayload,
    normalizeApiBaseUrl,
  };
}
