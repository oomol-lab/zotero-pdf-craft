import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  PdfCraftClient,
  PdfCraftApiError,
  buildLaunchPayload,
  normalizeApiBaseUrl,
} = require("../src/client.js");

test("normalizeApiBaseUrl strips trailing slashes and applies default", () => {
  assert.equal(
    normalizeApiBaseUrl(""),
    "https://api.pdfcraft.ai/v1/pcc-api"
  );
  assert.equal(
    normalizeApiBaseUrl("https://api.pdfcraft.ai/v1/pcc-api///"),
    "https://api.pdfcraft.ai/v1/pcc-api"
  );
});

test("buildLaunchPayload validates PDF layout translation, bilingual EPUB, OCR EPUB, and Markdown", () => {
  assert.deepEqual(
    buildLaunchPayload({
      inputFormat: "pdf",
      outputFormat: "pdf",
      targetLanguage: "ja",
      renderingMode: "bilingual", // PDF output forces replace
      refinement: "refinement_with_footnotes",
    }),
    {
      output_format: "pdf",
      refinement: "refinement_with_footnotes",
      target_language: "ja",
      rendering_mode: "replace",
    }
  );

  assert.deepEqual(
    buildLaunchPayload({
      inputFormat: "pdf",
      outputFormat: "epub",
      targetLanguage: "ko",
      renderingMode: "bilingual",
      refinement: "disabled",
      translationPrompt: "Keep equations intact.",
    }),
    {
      output_format: "epub",
      refinement: "disabled",
      target_language: "ko",
      rendering_mode: "bilingual",
      translation_prompt: "Keep equations intact.",
    }
  );

  // OCR only (no translation)
  assert.deepEqual(
    buildLaunchPayload({
      inputFormat: "pdf",
      outputFormat: "epub",
      targetLanguage: "",
      refinement: "refinement_with_footnotes",
    }),
    {
      output_format: "epub",
      refinement: "refinement_with_footnotes",
    }
  );

  // PDF output without targetLanguage must throw
  assert.throws(
    () =>
      buildLaunchPayload({
        inputFormat: "pdf",
        outputFormat: "pdf",
        targetLanguage: "",
      }),
    PdfCraftApiError
  );

  // Invalid language must throw
  assert.throws(
    () =>
      buildLaunchPayload({
        inputFormat: "pdf",
        outputFormat: "epub",
        targetLanguage: "xx-INVALID",
      }),
    PdfCraftApiError
  );
});

test("runTransform executes full flow without leaking Authorization to storage URLs and retries 429", async () => {
  const calls = [];
  let observeCalls = 0;

  const mockHttp = async (req) => {
    calls.push(req);

    if (req.method === "POST" && req.url.endsWith("/transforms")) {
      assert.equal(req.headers.Authorization, "Bearer test_key_123");
      return {
        status: 200,
        headers: {},
        text: JSON.stringify({ uuid: "uuid-abc-123" }),
      };
    }

    if (req.method === "GET" && req.url.endsWith("/transforms/uuid-abc-123/upload-urls")) {
      assert.equal(req.headers.Authorization, "Bearer test_key_123");
      return {
        status: 200,
        headers: {},
        text: JSON.stringify({
          put_url: "https://storage.example.com/signed-upload?sig=xyz",
          headers: { "Content-Type": "application/pdf", "x-amz-acl": "private" },
        }),
      };
    }

    if (req.method === "PUT" && req.url.startsWith("https://storage.example.com/signed-upload")) {
      assert.equal(req.headers.Authorization, undefined);
      assert.equal(req.headers.authorization, undefined);
      assert.equal(req.headers["Content-Type"], "application/pdf");
      assert.ok(req.body instanceof Uint8Array);
      return { status: 200, headers: {}, text: "" };
    }

    if (req.method === "POST" && req.url.endsWith("/transforms/uuid-abc-123/launch")) {
      const payload = JSON.parse(req.body);
      assert.equal(payload.output_format, "pdf");
      assert.equal(payload.target_language, "zh-CN");
      assert.equal(payload.rendering_mode, "replace");
      return { status: 202, headers: {}, text: "{}" };
    }

    if (req.method === "GET" && req.url.endsWith("/transforms/uuid-abc-123/observation")) {
      observeCalls += 1;
      if (observeCalls === 1) {
        return { status: 429, headers: { "retry-after": "0.01" }, text: "rate limited" };
      }
      if (observeCalls === 2) {
        return {
          status: 200,
          headers: {},
          text: JSON.stringify({
            status: "running",
            progress: { queued: false, stage: "translate", completed_pages: 5, total_pages: 10 },
          }),
        };
      }
      return {
        status: 200,
        headers: {},
        text: JSON.stringify({
          status: "succeeded",
          download_urls: {
            get_url: "https://storage.example.com/signed-download?sig=dl",
          },
        }),
      };
    }

    if (req.method === "GET" && req.url.startsWith("https://storage.example.com/signed-download")) {
      assert.equal(req.headers.Authorization, undefined);
      assert.equal(req.headers.authorization, undefined);
      return {
        status: 200,
        headers: {},
        bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]), // %PDF
      };
    }

    throw new Error(`Unexpected request: ${req.method} ${req.url}`);
  };

  const progressEvents = [];
  const client = new PdfCraftClient({
    apiKey: "test_key_123",
    httpRequest: mockHttp,
    sleep: async () => {},
    pollIntervalMs: 1,
  });

  const result = await client.runTransform({
    inputFormat: "pdf",
    inputFilename: "paper.pdf",
    fileBytes: new Uint8Array([1, 2, 3, 4]),
    outputFormat: "pdf",
    targetLanguage: "zh-CN",
    renderingMode: "replace",
    onProgress: (ev) => progressEvents.push(ev),
  });

  assert.equal(result.uuid, "uuid-abc-123");
  assert.deepEqual(Array.from(result.bytes), [0x25, 0x50, 0x44, 0x46]);
  assert.ok(progressEvents.some((e) => e.phase === "running" && e.completedPages === 5));
  assert.ok(progressEvents.some((e) => e.phase === "done" && e.percent === 100));
});

test("PdfCraftApiError classifies 401, 402, and 409 errors properly", async () => {
  const mkClient = (status, body) =>
    new PdfCraftClient({
      apiKey: "k",
      httpRequest: async () => ({ status, headers: {}, text: JSON.stringify(body) }),
      sleep: async () => {},
    });

  await assert.rejects(
    () => mkClient(401, { error: { code: "INVALID_API_KEY", message: "Bad key" } }).createTransform({ inputFilename: "a.pdf" }),
    (err) => err instanceof PdfCraftApiError && err.isAuthError === true
  );

  await assert.rejects(
    () => mkClient(402, { error: { code: "INSUFFICIENT_CREDITS", message: "Top up" } }).createTransform({ inputFilename: "a.pdf" }),
    (err) => err instanceof PdfCraftApiError && err.isInsufficientCredits === true
  );

  await assert.rejects(
    () => mkClient(409, { error: { code: "TRANSFORM_CONCURRENCY_LIMIT", message: "Max 3" } }).createTransform({ inputFilename: "a.pdf" }),
    (err) => err instanceof PdfCraftApiError && err.isConcurrencyLimit === true
  );
});
