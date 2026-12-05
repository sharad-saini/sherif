import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const HOST = "127.0.0.1";
const DEFAULT_PORT = 4173;
const OLLAMA_BASE = "http://127.0.0.1:11434";
const GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const GEMINI_MODEL = "gemini-4-hydrogen";
const GOOGLE_MAPS_BROWSER_API_KEY = process.env.GOOGLE_MAPS_BROWSER_API_KEY ?? "";
const MAX_BODY_BYTES = 16 * 1024;
const MAX_VISION_BODY_BYTES = 2 * 1024 * 1024;
const MAX_VISION_IMAGE_BYTES = 1_400_000;
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json; charset=utf-8"
};
const SECURITY_HEADERS = {
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; frame-src https://www.google.com/maps/; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "microphone=(self), camera=(), display-capture=(self), geolocation=()",
  "Cross-Origin-Resource-Policy": "same-origin"
};

function sendJson(response, status, value, headOnly = false) {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    ...SECURITY_HEADERS,
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  response.end(headOnly ? undefined : body);
}

function localHostAllowed(hostHeader, port) {
  const expectedPort = String(port);
  return hostHeader === `${HOST}:${expectedPort}` ||
    hostHeader === `localhost:${expectedPort}`;
}

function originAllowed(origin, hostHeader, port) {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "http:" &&
      (parsed.hostname === HOST || parsed.hostname === "localhost") &&
      parsed.port === String(port) &&
      parsed.host.toLowerCase() === hostHeader.toLowerCase();
  } catch {
    return false;
  }
}

function readJsonBody(request, response, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const type = request.headers["content-type"] ?? "";
    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(type)) {
      sendJson(response, 415, { error: "Expected Content-Type: application/json." });
      request.resume();
      reject(new Error("request rejected"));
      return;
    }

    const length = Number(request.headers["content-length"] ?? 0);
    if (!Number.isFinite(length) || length < 0 || length > maxBytes) {
      sendJson(response, 413, { error: "Request body is too large." });
      request.resume();
      reject(new Error("request rejected"));
      return;
    }

    const chunks = [];
    let size = 0;
    let settled = false;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes && !settled) {
        settled = true;
        sendJson(response, 413, { error: "Request body is too large." });
        request.resume();
        reject(new Error("request rejected"));
        return;
      }
      if (!settled) chunks.push(chunk);
    });
    request.on("end", () => {
      if (settled) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Request body must be valid JSON."));
      }
    });
    request.on("error", (error) => {
      if (!settled) reject(error);
    });
  });
}

async function getOllamaModels() {
  let response;
  try {
    response = await fetch(`${OLLAMA_BASE}/api/tags`, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(2500)
    });
  } catch {
    return {
      available: false,
      models: [],
      message: "Ollama is not responding at 127.0.0.1:11434. Start Ollama locally, then check again."
    };
  }

  if (!response.ok) {
    return {
      available: false,
      models: [],
      message: `Ollama returned HTTP ${response.status} while listing local models.`
    };
  }

  try {
    const data = await response.json();
    const models = Array.isArray(data.models)
      ? data.models
          .filter((model) => model && typeof model.name === "string" && model.name.length > 0 && model.name.length <= 160)
          .map((model) => ({
            name: model.name,
            size: Number.isSafeInteger(model.size) && model.size >= 0 ? model.size : null
          }))
      : [];
    return { available: true, models, message: null };
  } catch {
    return {
      available: false,
      models: [],
      message: "Ollama returned an unreadable model list. Check the local Ollama service."
    };
  }
}

function validChatPayload(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const allowed = new Set(["message", "model", "language"]);
  if (Object.keys(value).some((key) => !allowed.has(key))) return false;
  return typeof value.message === "string" &&
    value.message.trim().length > 0 &&
    value.message.length <= 4000 &&
    typeof value.model === "string" &&
    value.model.length > 0 &&
    value.model.length <= 160 &&
    /^[\p{L}\p{N}_.:/-]+$/u.test(value.model) &&
    (value.language === undefined || ["en", "es", "ar"].includes(value.language));
}

export function validVisionPayload(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const allowed = new Set(["model", "prompt", "image", "mimeType"]);
  if (Object.keys(value).length !== allowed.size || Object.keys(value).some((key) => !allowed.has(key))) return false;
  if (typeof value.model !== "string" ||
      value.model.length < 1 ||
      value.model.length > 160 ||
      !/^[\p{L}\p{N}_.:/-]+$/u.test(value.model)) return false;
  if (typeof value.prompt !== "string" || !value.prompt.trim() || value.prompt.length > 1000) return false;
  if (value.mimeType !== "image/jpeg" ||
      typeof value.image !== "string" ||
      value.image.length === 0 ||
      value.image.length > Math.ceil(MAX_VISION_IMAGE_BYTES / 3) * 4 ||
      value.image.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value.image)) return false;

  const bytes = Buffer.from(value.image, "base64");
  return bytes.length > 4 &&
    bytes.length <= MAX_VISION_IMAGE_BYTES &&
    bytes.toString("base64") === value.image &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes.at(-2) === 0xff &&
    bytes.at(-1) === 0xd9;
}

function validGeminiChatPayload(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const allowed = new Set(["message", "webSearch", "language"]);
  if (Object.keys(value).some((key) => !allowed.has(key))) return false;
  return typeof value.message === "string" &&
    value.message.trim().length > 0 &&
    value.message.length <= 4000 &&
    (value.webSearch === undefined || typeof value.webSearch === "boolean") &&
    (value.language === undefined || ["en", "es", "ar"].includes(value.language));
}

function extractGeminiOutput(value) {
  const textBlocks = [];
  const citations = new Map();
  for (const step of Array.isArray(value?.steps) ? value.steps : []) {
    if (step?.type !== "model_output" || !Array.isArray(step.content)) continue;
    for (const block of step.content) {
      if (block?.type !== "text" || typeof block.text !== "string") continue;
      textBlocks.push(block.text);
      for (const annotation of Array.isArray(block.annotations) ? block.annotations : []) {
        if (annotation?.type !== "url_citation" ||
            typeof annotation.url !== "string" ||
            typeof annotation.title !== "string") continue;
        try {
          const url = new URL(annotation.url);
          if (url.protocol !== "https:" || url.username || url.password) continue;
          citations.set(url.href, {
            title: annotation.title.slice(0, 160),
            url: url.href
          });
        } catch {
          continue;
        }
      }
    }
  }
  const reply = typeof value?.output_text === "string" ? value.output_text : textBlocks.join("\n").trim();
  return {
    reply: reply.length <= 20000 ? reply : "",
    sources: [...citations.values()].slice(0, 32)
  };
}

async function modelHasVisionCapability(model) {
  try {
    const response = await fetch(`${OLLAMA_BASE}/api/show`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ model }),
      redirect: "error",
      signal: AbortSignal.timeout(2500)
    });
    if (!response.ok) return null;
    const data = await response.json();
    return Array.isArray(data?.capabilities)
      ? data.capabilities.includes("vision")
      : null;
  } catch {
    return null;
  }
}

async function handleVision(request, response, clientSignal) {
  let payload;
  try {
    payload = await readJsonBody(request, response, MAX_VISION_BODY_BYTES);
  } catch (error) {
    if (!response.headersSent) sendJson(response, 400, { error: error.message });
    return;
  }

  if (!validVisionPayload(payload)) {
    sendJson(response, 400, {
      error: "INVALID_VISION_REQUEST",
      message: "Send an installed model, a prompt up to 1,000 characters, and one bounded JPEG still frame."
    });
    return;
  }

  const result = await getOllamaModels();
  if (clientSignal?.aborted) return;
  if (!result.available) {
    sendJson(response, 503, {
      error: "OLLAMA_UNAVAILABLE",
      message: result.message
    });
    return;
  }
  if (!result.models.some((model) => model.name === payload.model)) {
    sendJson(response, 404, {
      error: "MODEL_NOT_FOUND",
      message: "That model is not installed in the local Ollama model list. Refresh the list and choose an installed model."
    });
    return;
  }

  const hasVision = await modelHasVisionCapability(payload.model);
  if (clientSignal?.aborted) return;
  if (hasVision === false) {
    sendJson(response, 422, {
      error: "VISION_MODEL_UNSUPPORTED",
      message: "This installed Ollama model does not advertise image support. Choose a vision-capable local model and try again."
    });
    return;
  }

  const proxyController = new AbortController();
  let timedOut = false;
  const abortForClient = () => proxyController.abort();
  clientSignal?.addEventListener("abort", abortForClient, { once: true });
  const timeoutId = setTimeout(() => {
    timedOut = true;
    proxyController.abort();
  }, 90000);
  try {
    const ollamaResponse = await fetch(`${OLLAMA_BASE}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        model: payload.model,
        messages: [
          {
            role: "system",
            content: "Answer the user's question with descriptions or advice grounded only in the supplied still frame. Be clear about uncertainty and do not guess hidden or personal details. You can describe and advise, but must never click, type, interact with the interface, claim to have changed or submitted anything, or imply that you performed an action."
          },
          {
            role: "user",
            content: payload.prompt,
            images: [payload.image]
          }
        ],
        stream: false
      }),
      redirect: "error",
      signal: proxyController.signal
    });
    if (!ollamaResponse.ok) {
      let detail = "";
      try {
        const errorBody = await ollamaResponse.json();
        detail = typeof errorBody?.error === "string" ? errorBody.error : "";
      } catch {
        // Keep local service details out of the response.
      }
      const unsupported = /vision|image|multimodal|does not support/i.test(detail);
      sendJson(response, 502, {
        error: unsupported ? "VISION_MODEL_UNSUPPORTED" : "OLLAMA_VISION_FAILED",
        message: unsupported
          ? "This Ollama model did not accept image input. Choose a vision-capable local model and try again."
          : `Ollama returned HTTP ${ollamaResponse.status} for the local vision request. Check the model service and try again.`
      });
      return;
    }

    let data;
    try {
      data = await ollamaResponse.json();
    } catch {
      sendJson(response, 502, {
        error: "OLLAMA_INVALID_RESPONSE",
        message: "Ollama returned an unreadable vision response. No analysis was generated by this app."
      });
      return;
    }
    const reply = data?.message?.content;
    if (typeof reply !== "string" || !reply.trim() || reply.length > 20000) {
      sendJson(response, 502, {
        error: "OLLAMA_INVALID_RESPONSE",
        message: "Ollama did not return a usable vision response. No analysis was generated by this app."
      });
      return;
    }
    sendJson(response, 200, { reply });
  } catch (error) {
    if (clientSignal?.aborted || response.destroyed) return;
    const requestTimedOut = timedOut || error?.name === "TimeoutError";
    sendJson(response, requestTimedOut ? 504 : 502, {
      error: requestTimedOut ? "OLLAMA_TIMEOUT" : "OLLAMA_CONNECTION_FAILED",
      message: requestTimedOut
        ? "Ollama did not finish analyzing the frame in time. No response was generated; try again or check the local model."
        : "The local Ollama vision request failed. Check Ollama and try again."
    });
  } finally {
    clearTimeout(timeoutId);
    clientSignal?.removeEventListener("abort", abortForClient);
  }
}

async function handleChat(request, response, clientSignal) {
  let payload;
  try {
    payload = await readJsonBody(request, response);
  } catch (error) {
    if (!response.headersSent) sendJson(response, 400, { error: error.message });
    return;
  }

  if (!validChatPayload(payload)) {
    sendJson(response, 400, {
      error: "Invalid chat request. Send only a message (up to 4,000 characters), installed model name, and supported language."
    });
    return;
  }

  const result = await getOllamaModels();
  if (clientSignal?.aborted) return;
  if (!result.available) {
    sendJson(response, 503, {
      error: "OLLAMA_UNAVAILABLE",
      message: result.message
    });
    return;
  }
  if (!result.models.some((model) => model.name === payload.model)) {
    sendJson(response, 404, {
      error: "MODEL_NOT_FOUND",
      message: "That model is not installed in the local Ollama model list. Refresh the list and choose an installed model."
    });
    return;
  }

  const languageNames = { en: "English", es: "Spanish", ar: "Arabic" };
  const language = languageNames[payload.language ?? "en"];
  const proxyController = new AbortController();
  let timedOut = false;
  const abortForClient = () => proxyController.abort();
  clientSignal?.addEventListener("abort", abortForClient, { once: true });
  const timeoutId = setTimeout(() => {
    timedOut = true;
    proxyController.abort();
  }, 60000);
  try {
    const ollamaResponse = await fetch(`${OLLAMA_BASE}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        model: payload.model,
        messages: [
          {
            role: "system",
            content: `Reply in ${language}. Do not claim to have performed real-world actions. You cannot access tools, files, or services.`
          },
          { role: "user", content: payload.message }
        ],
        stream: false
      }),
      redirect: "error",
      signal: proxyController.signal
    });
    if (!ollamaResponse.ok) {
      sendJson(response, 502, {
        error: "OLLAMA_CHAT_FAILED",
        message: `Ollama returned HTTP ${ollamaResponse.status}. Check the local model service and try again.`
      });
      return;
    }

    const data = await ollamaResponse.json();
    const reply = data?.message?.content;
    if (typeof reply !== "string" || !reply.trim() || reply.length > 20000) {
      sendJson(response, 502, {
        error: "OLLAMA_INVALID_RESPONSE",
        message: "Ollama did not return a usable reply. No response was generated by this app."
      });
      return;
    }
    sendJson(response, 200, { reply });
  } catch (error) {
    if (clientSignal?.aborted || response.destroyed) return;
    const requestTimedOut = timedOut || error?.name === "TimeoutError";
    sendJson(response, requestTimedOut ? 504 : 502, {
      error: requestTimedOut ? "OLLAMA_TIMEOUT" : "OLLAMA_CONNECTION_FAILED",
      message: requestTimedOut
        ? "Ollama did not finish in time. No response was generated; try again or check the local model."
        : "The local Ollama chat request failed. Check Ollama and try again."
    });
  } finally {
    clearTimeout(timeoutId);
    clientSignal?.removeEventListener("abort", abortForClient);
  }
}

async function handleGeminiChat(request, response, clientSignal, apiKey, fetchImpl) {
  let payload;
  try {
    payload = await readJsonBody(request, response);
  } catch (error) {
    if (!response.headersSent) sendJson(response, 400, { error: error.message });
    return;
  }

  if (!validGeminiChatPayload(payload)) {
    sendJson(response, 400, {
      error: "Invalid Gemini request. Send only a message (up to 4,000 characters), optional web-search flag, and supported language."
    });
    return;
  }
  if (!apiKey) {
    sendJson(response, 503, {
      error: "GEMINI_NOT_CONFIGURED",
      message: "Gemini is not configured. Set GEMINI_API_KEY in the server environment and restart ORION."
    });
    return;
  }
  if (clientSignal?.aborted) return;

  const languageNames = { en: "English", es: "Spanish", ar: "Arabic" };
  const language = languageNames[payload.language ?? "en"];
  const body = {
    model: GEMINI_MODEL,
    input: `Reply in ${language}. Do not claim to perform real-world actions or access this device.\n\n${payload.message}`,
    ...(payload.webSearch ? { tools: [{ type: "google_search" }] } : {})
  };
  const proxyController = new AbortController();
  let timedOut = false;
  const abortForClient = () => proxyController.abort();
  clientSignal?.addEventListener("abort", abortForClient, { once: true });
  const timeoutId = setTimeout(() => {
    timedOut = true;
    proxyController.abort();
  }, 60000);

  try {
    const geminiResponse = await fetchImpl(GEMINI_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-goog-api-key": apiKey,
        "Api-Revision": "2026-05-20"
      },
      body: JSON.stringify(body),
      redirect: "error",
      signal: proxyController.signal
    });
    if (!geminiResponse.ok) {
      const message = geminiResponse.status === 401 || geminiResponse.status === 403
        ? "Gemini rejected the configured API key. Check its permissions and enabled API."
        : geminiResponse.status === 429
          ? "Gemini usage is currently rate-limited. Check your quota and billing."
          : `Gemini returned HTTP ${geminiResponse.status}. Check the service configuration and try again.`;
      sendJson(response, 502, { error: "GEMINI_REQUEST_FAILED", message });
      return;
    }

    let data;
    try {
      data = await geminiResponse.json();
    } catch {
      sendJson(response, 502, {
        error: "GEMINI_INVALID_RESPONSE",
        message: "Gemini returned an unreadable response. No reply was generated by ORION."
      });
      return;
    }
    const result = extractGeminiOutput(data);
    if (!result.reply.trim()) {
      sendJson(response, 502, {
        error: "GEMINI_INVALID_RESPONSE",
        message: "Gemini did not return a usable text reply. No reply was generated by ORION."
      });
      return;
    }
    sendJson(response, 200, result);
  } catch (error) {
    if (clientSignal?.aborted || response.destroyed) return;
    const requestTimedOut = timedOut || error?.name === "TimeoutError";
    sendJson(response, requestTimedOut ? 504 : 502, {
      error: requestTimedOut ? "GEMINI_TIMEOUT" : "GEMINI_CONNECTION_FAILED",
      message: requestTimedOut
        ? "Gemini did not finish in time. Check the service or try again."
        : "The Gemini request failed before a reply was returned. Check the server connection and try again."
    });
  } finally {
    clearTimeout(timeoutId);
    clientSignal?.removeEventListener("abort", abortForClient);
  }
}

async function serveFile(request, response, pathname) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    sendJson(response, 405, { error: "Method not allowed." });
    return;
  }

  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    sendJson(response, 400, { error: "Invalid URL path." });
    return;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) {
    sendJson(response, 400, { error: "Invalid URL path." });
    return;
  }
  const relativePath = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "").replaceAll("/", path.sep);
  const filePath = path.resolve(PUBLIC_DIR, relativePath);
  const relative = path.relative(PUBLIC_DIR, filePath);
  if (relative.startsWith(`..${path.sep}`) || relative === ".." || path.isAbsolute(relative)) {
    sendJson(response, 404, { error: "Not found." });
    return;
  }

  try {
    const publicRoot = await fs.realpath(PUBLIC_DIR);
    const actualPath = await fs.realpath(filePath);
    const actualRelative = path.relative(publicRoot, actualPath);
    if (actualRelative.startsWith(`..${path.sep}`) || actualRelative === ".." || path.isAbsolute(actualRelative)) {
      sendJson(response, 404, { error: "Not found." });
      return;
    }
    const stat = await fs.stat(actualPath);
    if (!stat.isFile()) {
      sendJson(response, 404, { error: "Not found." });
      return;
    }
    const extension = path.extname(actualPath).toLowerCase();
    response.writeHead(200, {
      ...SECURITY_HEADERS,
      "Cache-Control": "no-cache",
      "Content-Type": MIME_TYPES[extension] ?? "application/octet-stream",
      "Content-Length": stat.size
    });
    if (request.method === "HEAD") {
      response.end();
    } else {
      const contents = await fs.readFile(actualPath);
      response.end(contents);
    }
  } catch {
    sendJson(response, 404, { error: "Not found." });
  }
}

export function createAppServer({
  port = DEFAULT_PORT,
  geminiApiKey = process.env.GEMINI_API_KEY,
  googleMapsBrowserApiKey = GOOGLE_MAPS_BROWSER_API_KEY,
  fetchImpl = fetch
} = {}) {
  const appServer = http.createServer(async (request, response) => {
    const actualPort = appServer.address()?.port ?? port;
    const hostHeader = request.headers.host ?? "";
    if (!localHostAllowed(hostHeader, actualPort)) {
      sendJson(response, 421, { error: "This app accepts requests only through its local address." });
      return;
    }
    if (!originAllowed(request.headers.origin, hostHeader, actualPort)) {
      sendJson(response, 403, { error: "Cross-origin requests are not accepted." });
      return;
    }

    let pathname;
    try {
      pathname = new URL(request.url, `http://${hostHeader}`).pathname;
    } catch {
      sendJson(response, 400, { error: "Invalid request URL." });
      return;
    }

    if (pathname === "/api/health") {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed." });
        return;
      }
      sendJson(response, 200, {
        ok: true,
        app: "ORION",
        message: "The local ORION app server is running."
      });
      return;
    }

    if (pathname === "/api/models") {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed." });
        return;
      }
      const result = await getOllamaModels();
      sendJson(response, result.available ? 200 : 503, result);
      return;
    }

    if (pathname === "/api/gemini/status") {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed." });
        return;
      }
      sendJson(response, 200, {
        configured: Boolean(geminiApiKey),
        model: geminiApiKey ? GEMINI_MODEL : null,
        webSearch: Boolean(geminiApiKey)
      });
      return;
    }

    if (pathname === "/api/maps/config") {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed." });
        return;
      }
      sendJson(response, 200, {
        configured: Boolean(googleMapsBrowserApiKey),
        browserApiKey: googleMapsBrowserApiKey || null
      });
      return;
    }

    if (pathname === "/api/maps/status") {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed." });
        return;
      }
      sendJson(response, 200, { configured: Boolean(googleMapsBrowserApiKey) });
      return;
    }

    if (pathname === "/api/gemini/chat") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed." });
        return;
      }
      const clientController = new AbortController();
      request.on("aborted", () => clientController.abort());
      response.on("close", () => {
        if (!response.writableEnded) clientController.abort();
      });
      await handleGeminiChat(request, response, clientController.signal, geminiApiKey, fetchImpl);
      return;
    }

    if (pathname === "/api/chat") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed." });
        return;
      }
      const clientController = new AbortController();
      request.on("aborted", () => clientController.abort());
      response.on("close", () => {
        if (!response.writableEnded) clientController.abort();
      });
      await handleChat(request, response, clientController.signal);
      return;
    }

    if (pathname === "/api/vision") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed." });
        return;
      }
      const clientController = new AbortController();
      request.on("aborted", () => clientController.abort());
      response.on("close", () => {
        if (!response.writableEnded) clientController.abort();
      });
      await handleVision(request, response, clientController.signal);
      return;
    }

    if (pathname.startsWith("/api/")) {
      sendJson(response, 404, { error: "Not found." });
      return;
    }
    await serveFile(request, response, pathname);
  });
  return appServer;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.ORION_PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error("ORION_PORT must be an integer between 1 and 65535.");
    process.exitCode = 1;
  } else {
    const server = createAppServer({ port });
    server.listen(port, HOST, () => {
      console.log(`ORION is available at http://${HOST}:${port}`);
      console.log("The server proxies chat and explicit still-frame vision requests only to Ollama at 127.0.0.1:11434.");
    });
  }
}
