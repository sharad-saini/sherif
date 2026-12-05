import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { createAppServer, validVisionPayload } from "../server.js";

const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x00, 0xff, 0xd9]).toString("base64");

let server;
let baseUrl;

before(async () => {
  server = createAppServer({ port: 0 });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (!server?.listening) return;
  server.close();
  await once(server, "close");
});

test("health endpoint reports only the local app server state", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    app: "ORION",
    message: "The local ORION app server is running."
  });
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.match(response.headers.get("content-security-policy"), /connect-src 'self'/);
});

test("Gemini status and missing-key errors never expose provider credentials", async (t) => {
  const isolated = createAppServer({ port: 0, geminiApiKey: "" });
  isolated.listen(0, "127.0.0.1");
  await once(isolated, "listening");
  t.after(async () => {
    isolated.close();
    await once(isolated, "close");
  });
  const url = `http://127.0.0.1:${isolated.address().port}`;

  const statusResponse = await fetch(`${url}/api/gemini/status`);
  assert.deepEqual(await statusResponse.json(), {
    configured: false,
    model: null,
    webSearch: false
  });
  const mapsConfig = await fetch(`${url}/api/maps/config`);
  assert.deepEqual(await mapsConfig.json(), { configured: false, browserApiKey: null });
  const mapsStatus = await fetch(`${url}/api/maps/status`);
  assert.deepEqual(await mapsStatus.json(), { configured: false });
  const chatResponse = await fetch(`${url}/api/gemini/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Hello" })
  });
  assert.equal(chatResponse.status, 503);
  assert.equal((await chatResponse.json()).error, "GEMINI_NOT_CONFIGURED");
});

test("Gemini chat validates requests and returns grounded citations through a fixed endpoint", async (t) => {
  let upstreamUrl;
  let upstreamOptions;
  const upstreamBody = {
    steps: [{
      type: "model_output",
      content: [{
        type: "text",
        text: "A current answer.",
        annotations: [
          { type: "url_citation", url: "https://example.com/source", title: "Example source" },
          { type: "url_citation", url: "javascript:alert(1)", title: "Unsafe source" }
        ]
      }]
    }]
  };
  const isolated = createAppServer({
    port: 0,
    geminiApiKey: "test-key-not-for-production",
    googleMapsBrowserApiKey: "restricted-browser-key",
    fetchImpl: async (url, options) => {
      upstreamUrl = url;
      upstreamOptions = options;
      return new Response(JSON.stringify(upstreamBody), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
  });
  isolated.listen(0, "127.0.0.1");
  await once(isolated, "listening");
  t.after(async () => {
    isolated.close();
    await once(isolated, "close");
  });
  const url = `http://127.0.0.1:${isolated.address().port}`;

  const statusResponse = await fetch(`${url}/api/gemini/status`);
  const status = await statusResponse.json();
  assert.equal(status.configured, true);
  assert.equal(status.webSearch, true);
  assert.doesNotMatch(JSON.stringify(status), /test-key/);
  assert.match(statusResponse.headers.get("content-security-policy"), /frame-src https:\/\/www\.google\.com\/maps\//);

  const mapsConfig = await fetch(`${url}/api/maps/config`);
  assert.deepEqual(await mapsConfig.json(), {
    configured: true,
    browserApiKey: "restricted-browser-key"
  });
  const mapsStatus = await fetch(`${url}/api/maps/status`);
  assert.deepEqual(await mapsStatus.json(), { configured: true });

  const invalid = await fetch(`${url}/api/gemini/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Hello", url: "https://attacker.invalid" })
  });
  assert.equal(invalid.status, 400);
  assert.equal(upstreamUrl, undefined);

  const response = await fetch(`${url}/api/gemini/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Find a current answer", language: "en", webSearch: true })
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    reply: "A current answer.",
    sources: [{ title: "Example source", url: "https://example.com/source" }]
  });
  assert.equal(upstreamUrl, "https://generativelanguage.googleapis.com/v1beta/interactions");
  assert.equal(upstreamOptions.headers["x-goog-api-key"], "test-key-not-for-production");
  assert.equal(upstreamOptions.redirect, "error");
  const requestBody = JSON.parse(upstreamOptions.body);
  assert.equal(requestBody.model, "gemini-4-hydrogen");
  assert.deepEqual(requestBody.tools, [{ type: "google_search" }]);
  assert.match(requestBody.input, /Find a current answer/);
});

test("chat endpoint rejects wrong content type and unrecognized request fields", async () => {
  const wrongType = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    body: JSON.stringify({ message: "hello", model: "local" })
  });
  assert.equal(wrongType.status, 415);

  const extraField = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "hello", model: "local", url: "http://example.invalid" })
  });
  assert.equal(extraField.status, 400);
});

test("chat endpoint enforces the request body size limit", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "x".repeat(20000), model: "local" })
  });
  assert.equal(response.status, 413);
});

test("vision payload validation accepts only bounded JPEG frame requests", () => {
  const valid = {
    model: "local-vision:latest",
    prompt: "Describe this screen.",
    image: validJpeg,
    mimeType: "image/jpeg"
  };
  assert.equal(validVisionPayload(valid), true);
  assert.equal(validVisionPayload({ ...valid, prompt: "What is the dialog asking me to do?" }), true);
  assert.equal(validVisionPayload({ ...valid, prompt: "x".repeat(1001) }), false);
  assert.equal(validVisionPayload({ ...valid, mimeType: "image/png" }), false);
  assert.equal(validVisionPayload({ ...valid, image: "not-base64" }), false);
  assert.equal(validVisionPayload({ ...valid, extra: "unexpected" }), false);
  assert.equal(validVisionPayload({ ...valid, prompt: "x".repeat(1001) }), false);
  const oversized = Buffer.alloc(1_400_001);
  oversized[0] = 0xff;
  oversized[1] = 0xd8;
  oversized[2] = 0xff;
  oversized[oversized.length - 2] = 0xff;
  oversized[oversized.length - 1] = 0xd9;
  assert.equal(validVisionPayload({ ...valid, image: oversized.toString("base64") }), false);
});

test("vision endpoint rejects wrong MIME, wrong shape, and oversized bodies", async () => {
  const wrongMime = await fetch(`${baseUrl}/api/vision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "local-vision",
      prompt: "Describe this.",
      image: validJpeg,
      mimeType: "image/png"
    })
  });
  assert.equal(wrongMime.status, 400);
  assert.equal((await wrongMime.json()).error, "INVALID_VISION_REQUEST");

  const wrongShape = await fetch(`${baseUrl}/api/vision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: "local-vision", prompt: "Describe this.", image: validJpeg })
  });
  assert.equal(wrongShape.status, 400);

  const tooLarge = await fetch(`${baseUrl}/api/vision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "local-vision",
      prompt: "Describe this.",
      image: "A".repeat(2_100_000),
      mimeType: "image/jpeg"
    })
  });
  assert.equal(tooLarge.status, 413);
});

test("vision endpoint reports Ollama absence explicitly without generating a reply", async () => {
  const modelsResponse = await fetch(`${baseUrl}/api/models`);
  const models = await modelsResponse.json();
  if (models.available) return;

  const response = await fetch(`${baseUrl}/api/vision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "orion-test-vision-model",
      prompt: "Describe this screen.",
      image: validJpeg,
      mimeType: "image/jpeg"
    })
  });
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.error, "OLLAMA_UNAVAILABLE");
  assert.match(body.message, /Ollama is not responding at 127\.0\.0\.1:11434/);
  assert.equal(body.reply, undefined);
});

test("same-origin checks reject remote browser origins", async () => {
  const response = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: "https://example.invalid" }
  });
  assert.equal(response.status, 403);
});

test("same-origin validation does not treat localhost and loopback IP as interchangeable", async () => {
  const status = await new Promise((resolve, reject) => {
    const port = server.address().port;
    const request = httpRequest({
      hostname: "127.0.0.1",
      port,
      path: "/api/health",
      headers: { Host: `localhost:${port}`, Origin: baseUrl }
    }, (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    request.on("error", reject);
    request.end();
  });
  assert.equal(status, 403);
});

test("static app shell is served while parent paths stay outside the public directory", async () => {
  const shell = await fetch(`${baseUrl}/`);
  assert.equal(shell.status, 200);
  assert.match(shell.headers.get("content-type"), /text\/html/);
  assert.match(await shell.text(), /ORION — Personal assistant/);

  const outside = await fetch(`${baseUrl}/%2e%2e/server.js`);
  assert.equal(outside.status, 404);
  assert.doesNotMatch(await outside.text(), /OLLAMA_BASE/);
});

test("model availability and absent-model chat responses are explicit", async () => {
  const modelsResponse = await fetch(`${baseUrl}/api/models`);
  const models = await modelsResponse.json();
  assert.ok([200, 503].includes(modelsResponse.status));
  assert.equal(typeof models.available, "boolean");

  const chatResponse = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "Do not generate a reply in this test.",
      model: "__orion_test_model_that_is_not_installed__",
      language: "en"
    })
  });
  const chat = await chatResponse.json();
  if (!models.available) {
    assert.equal(chatResponse.status, 503);
    assert.equal(chat.error, "OLLAMA_UNAVAILABLE");
    assert.match(chat.message, /Ollama is not responding at 127\.0\.0\.1:11434/);
  } else {
    assert.equal(chatResponse.status, 404);
    assert.equal(chat.error, "MODEL_NOT_FOUND");
    assert.match(chat.message, /not installed/);
  }
});
