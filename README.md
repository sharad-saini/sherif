# ORION — local-first personal assistant

ORION is a small, runnable Windows-friendly app. Notes, tasks, preferences, help, arithmetic, and local creator tools run in the browser. General chat defaults to Ollama on this computer; optional Gemini chat is available only when configured and selected.

## Run on Windows

1. Install Node.js 18 or newer if it is not already available.
2. Open PowerShell in this project folder and install the pinned local build dependencies:

   ```powershell
   npm install
   ```

   Three.js is bundled into the local Studio script at build time; it is not fetched by the browser.
3. Run in the same project folder:

   ```powershell
   npm start
   ```

4. Open **http://127.0.0.1:4173** in your browser. Leave the PowerShell window running while using ORION.

After installing the project dependencies, no model download is needed to run local commands or Studio tools. To use local general chat, install and start Ollama yourself, and have at least one model already installed. ORION does not install models. Use **Refresh** to check `127.0.0.1:11434` and select an installed model. If the local service is unavailable, the app says so; it does not invent an AI reply. Model responses may be inaccurate or unsourced; verify important claims independently.

## Optional Gemini chat and Google Search

Gemini is a separate, online provider. Configure `GEMINI_API_KEY` in the environment of the PowerShell window that starts ORION, then restart the server. Keep this key out of source files and browser code. In the app, explicitly choose **Gemini · online**; only then are submitted non-command prompts sent to Google's Gemini API. Google Search grounding is off by default and is enabled separately with **Use Google Search**. Search citations are shown as safe HTTPS links. Gemini requires Google API access and may incur charges; set API restrictions, quotas, and billing controls in Google Cloud. Requests are not saved by ORION. The server does not expose the Gemini API key to the browser.

Google Custom Search JSON API is not the path for new integrations; ORION uses Gemini's Google Search grounding when that option is enabled. Gemini answers and citations can still be incomplete or incorrect. Check important information at its source.

## Local creator studio

Choose **Studio** in the assistant header to open the local tools:

- **Signal core** renders a draggable Three.js scene. **Orbital run** is a playable 30-second collection game with keyboard and touch controls.
- **Procedural score** creates an oscillator sequence with Web Audio only after you press **Start music**. Use **Stop** and the volume control to manage playback.
- **Local image edit** decodes a selected raster image into a browser canvas, applies brightness and contrast, and downloads a PNG. The image is not uploaded or persisted by ORION. The editor accepts PNG, JPEG, WebP, GIF, BMP, and AVIF files up to 20 MB.
- **Motion graphics** animates text or a selected image in a local canvas. Press **Render video** to create a six-second WebM using MediaRecorder, then use the explicit download link. This is not AI-generated video. Video export requires canvas capture, MediaRecorder, and a supported WebM codec.
- **Speech transcription** starts only after you press **Start microphone**. Captured words remain in the page for review; they are not saved or sent automatically. **Open assistant with reviewed text** is a separate, explicit action and fills a new assistant tab without submitting the text. Browser speech recognition may use a browser-provided service and is not guaranteed offline.

Three.js is pinned in `package.json` and bundled locally with esbuild (`npm run build`); the service worker caches the built local shell. Local media tools do not upload files. Speech recognition may use a browser-provided service. **Explore a place** is an explicit online Google Maps Embed API integration described below. If WebGL, MediaRecorder, or SpeechRecognition is unavailable, Studio reports the limitation and leaves the other tools available.

## Optional Google Maps

To enable **Explore a place**, enable Maps Embed API in a Google Cloud project, configure billing as Google requires, and set `GOOGLE_MAPS_BROWSER_API_KEY` in the PowerShell environment before starting ORION. The app sends only the place/address text you submit to Google Maps; it does not request GPS or save searches. No key is included in this project. A Maps browser key is public by design: restrict it to the Maps Embed API and the local HTTP referrers shown in Studio (the default server port is 4173; if you set `ORION_PORT`, use that port instead). The local server returns the key only to its same-origin UI when you submit a map search; this is not secret-key storage. Maps requires internet access and does not work offline.

## Optional screen context

In **Screen context**, choose **Share screen** and approve a screen, window, or tab in the browser's picker. The live preview stays in the browser; sharing by itself sends no image. Optionally enter a question (up to 400 characters), then separately choose **Analyze current frame**. ORION captures one still frame, scales it to a longest edge of at most 1,280 pixels, compresses it as a bounded JPEG, and sends that single frame and your question—or a default descriptive prompt—to the selected model through `POST /api/vision`. The model receives a fixed instruction to answer with frame-grounded descriptions or advice and never claim to interact with the interface or perform actions. The endpoint accepts only a bounded JPEG request and proxies it to the fixed local Ollama service at `127.0.0.1:11434`; it does not accept a destination URL. Chat's existing 16 KB request limit is unchanged.

Hide private information before sharing. The question and still frame are sent only when Analyze is explicitly clicked. ORION does not store or log captured frames, and API responses are not cached. Once a frame is sent, its handling or retention is specific to the installed Ollama version, model, and local setup; stopping sharing cancels an in-flight request where possible, but cannot recall a frame already delivered to Ollama. Text-only models may reject image input; use a model that supports vision. ORION only describes the frame and offers advice; it does not click, type, or carry out actions. Stop sharing to stop capture and clear the preview; **Pause assistant** also stops sharing and cancels any in-flight analysis. Screen sharing requires browser support, permission, and a secure context; `localhost` is supported, while some mobile browsers do not support screen capture. Audio and camera are not captured.

## Optional speech output

Speech output is **off by default**. You can enable **Speak assistant replies** in Settings. When enabled, ORION passes only its actual assistant reply text to the browser’s built-in speech-synthesis API; user messages and screen previews are not spoken. **Stop voice** cancels the current utterance, and pausing ORION also stops speech.

The available voice, speech processing, and whether speech works offline depend on the browser, operating system, and selected voice. Some browser/voice combinations may use a service outside this app; ORION cannot guarantee offline processing or determine how that service handles text. Enable speech only if you are comfortable with your browser’s behavior. Speech output does not enable microphone capture, device control, or other actions.

## Offline commands

- `help`
- `add note Remember the idea` / `list notes`
- `add task Book a table` / `list tasks`
- `complete task #1` / `complete note #1`
- `delete task #1` / `delete note #1`
- `calc (18 + 7) * 3`

Calculator input is parsed as arithmetic; JavaScript `eval` is not used. Supported operators are `+`, `-`, `*`, `/`, `%`, `^`, and parentheses. The parser bounds expression length, exponent size, and result magnitude.

## Local data and boundaries

- Notes, tasks, and assistant preferences are stored in this browser's local storage. Conversation messages last only for the open page and are not saved.
- If saved data is malformed or fails validation, ORION warns you and pauses writes to protect it. Use **Clear local data** to explicitly remove that data and resume saving.
- Local storage is not encrypted or authenticated. Other users of the same Windows account may be able to access it. Do not store sensitive information.
- Local model requests are proxied by the Node server only to the fixed loopback Ollama endpoint `127.0.0.1:11434`. If Gemini is explicitly selected, the typed prompt and reply language go to Google's fixed Gemini endpoint; the API key remains server-side. Google Search grounding is a separate opt-in. No arbitrary proxy URL, user-supplied credentials field, or tool execution is included.
- Screen sharing is opt-in and preview-only until an explicit single-frame analysis request. The vision endpoint strictly validates its model, prompt, MIME type, JPEG data, and body-size limit; its requests are not cached or logged.
- ORION does not access files, run shell commands, control a browser or device, or connect to email, messaging, calls, accounts, trades, or device location. Those capabilities are not implemented.
- Microphone input starts only after clicking the microphone button. Recognized text is shown for review and is not sent until you press **Send**. Browser speech recognition may use a browser-provided speech service; ORION does not promise that speech processing is offline.
- Optional speech output is off by default and sends only actual assistant reply text to the browser/operating-system speech engine when enabled. Its processing and offline behavior are browser-dependent; use **Stop voice** to cancel current speech.
- The server listens only on `127.0.0.1`. It is designed for one user on this computer, not as a shared or hardened service.

## Installable app / offline shell

The app includes a web manifest and service worker. The shell can be cached when first opened from localhost; offline commands continue to work from that cached shell. The service worker does not cache chat/API responses. This localhost setup is not an HTTPS deployment: Android installation is not supported or implied until the app is deployed over HTTPS.

## Tests

Run the test suite (which first bundles the local Studio script):

```powershell
npm test
```

The suite covers offline command parsing, safe calculator behavior, protected handling of malformed local data, browser media capability detection, HTTP request validation, same-origin checks, security headers, health status, bounded vision-frame validation, explicit local Ollama/model-unavailable responses, and Gemini/Maps configuration behavior. It does not install Ollama, download a model, or make remote requests.
