import { parseOfflineCommand } from "./commands.js";
import { createLocalStore, isValidTimestamp } from "./local-store.js";
import { createSpeechOutput } from "./speech-output.js";

const STORAGE_KEY = "orion.local.v1";
const DEFAULT_DATA = {
  settings: { name: "ORION", language: "en", speakReplies: false },
  items: []
};
function checkStorageAccess() {
  const probeKey = `${STORAGE_KEY}.probe`;
  try {
    localStorage.setItem(probeKey, "1");
    localStorage.removeItem(probeKey);
    return true;
  } catch {
    return false;
  }
}
const byId = (id) => document.getElementById(id);
const elements = {
  clock: byId("clock"),
  presence: byId("assistant-presence"),
  presenceStatus: byId("assistant-state-label"),
  speechStop: byId("speech-stop"),
  speechOutputSetting: byId("speech-output"),
  chat: byId("chat-log"),
  composer: byId("composer"),
  input: byId("message-input"),
  send: byId("send-button"),
  notice: byId("live-notice"),
  connection: byId("connection-label"),
  providerLabel: byId("provider-label"),
  indicator: byId("connection-indicator"),
  chatProvider: byId("chat-provider"),
  geminiSearchControl: byId("gemini-search-control"),
  geminiWebSearch: byId("gemini-web-search"),
  geminiSearchHelp: byId("gemini-search-help"),
  modelSelect: byId("model-select"),
  refresh: byId("refresh-models"),
  itemList: byId("item-list"),
  emptyList: byId("empty-list"),
  taskCount: byId("task-count"),
  noteCount: byId("note-count"),
  itemTotal: byId("item-total"),
  saveState: byId("save-state"),
  savedLabel: byId("saved-label"),
  storageWarning: byId("stored-data-warning"),
  pause: byId("pause-button"),
  pauseLabel: byId("pause-label"),
  clear: byId("clear-button"),
  mic: byId("mic-button"),
  micLabel: byId("mic-label"),
  screenPreview: byId("screen-preview"),
  screenEmpty: byId("screen-empty"),
  screenShare: byId("screen-share"),
  screenStop: byId("screen-stop"),
  screenAnalyze: byId("screen-analyze"),
  screenStatus: byId("screen-status"),
  screenBadge: byId("screen-active-badge"),
  screenPrompt: byId("screen-prompt"),
  settingsDialog: byId("settings-dialog"),
  settingsForm: byId("settings-form"),
  safetyDialog: byId("safety-dialog")
};

let storageAvailable = checkStorageAccess();
const localStore = createLocalStore(() => localStorage, STORAGE_KEY, validStoredData);
const storedData = localStore.load(DEFAULT_DATA);
let data = storedData.data;
let invalidStoredData = storedData.status === "invalid";
if (storedData.status === "unavailable") storageAvailable = false;
let activeFilter = "task";
let paused = false;
let recognizing = false;
let speechRecognition = null;
let ollamaAvailable = false;
let ollamaStatusMessage = "Checking Ollama…";
let geminiConfigured = false;
let geminiStatusError = false;
let modelRefreshBusy = false;
let activeRequestController = null;
let screenStream = null;
let screenRequestController = null;
let screenGeneration = 0;
let pendingVisionMessage = null;
let assistantState = "idle";
let nextItemId = data.items.reduce((highest, item) => Math.max(highest, item.id), 0) + 1;
const speechOutput = createSpeechOutput({
  synthesis: window.speechSynthesis,
  Utterance: window.SpeechSynthesisUtterance,
  onState: (state) => {
    if (state === "speaking" || assistantState === "speaking") setAssistantState(state);
  }
});
data.settings.speakReplies = data.settings.speakReplies === true;
speechOutput.setEnabled(data.settings.speakReplies);

function validStoredData(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const settings = value.settings;
  if (!settings || typeof settings !== "object" || !["en", "es", "ar"].includes(settings.language)) return false;
  if (typeof settings.name !== "string" || settings.name.trim().length < 1 || settings.name.length > 28) return false;
  if (settings.speakReplies !== undefined && typeof settings.speakReplies !== "boolean") return false;
  if (!Array.isArray(value.items)) return false;
  return value.items.every((item) =>
    item && Number.isSafeInteger(item.id) && item.id > 0 &&
    ["note", "task"].includes(item.kind) &&
    typeof item.text === "string" && item.text.length <= 300 &&
    typeof item.done === "boolean" &&
    isValidTimestamp(item.createdAt)
  );
}

function persistData() {
  if (invalidStoredData) {
    elements.saveState.textContent = "PROTECTED DATA";
    elements.saveState.title = "Saving is paused to protect unreadable saved data.";
    elements.savedLabel.textContent = "NOT OVERWRITTEN";
    setNotice("Saving is paused to protect unreadable saved data. Use Clear local data to remove it and resume saving.", "warning");
    return false;
  }
  const result = localStore.save(data);
  if (result.saved) {
    elements.saveState.textContent = "LOCAL STORAGE";
    elements.saveState.title = "Changes saved in this browser.";
    elements.savedLabel.textContent = "SAVED ON THIS DEVICE";
    storageAvailable = true;
    return true;
  } else {
    elements.saveState.textContent = "SESSION ONLY";
    elements.saveState.title = "Browser storage is unavailable; changes may not persist.";
    elements.savedLabel.textContent = "NOT PERSISTED";
    storageAvailable = false;
    setNotice("Browser storage is unavailable. Changes may not persist after closing this tab.", "warning");
    return false;
  }
}

function setNotice(message = "", kind = "info") {
  elements.notice.textContent = message;
  elements.notice.dataset.kind = kind;
}

function updateClock() {
  elements.clock.textContent = new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date());
}

function updateAssistantName() {
  document.querySelectorAll(".assistant-name").forEach((node) => {
    node.textContent = data.settings.name.toUpperCase();
  });
  byId("brand-link").setAttribute("aria-label", `${data.settings.name} home`);
}

function setAssistantState(state) {
  assistantState = state;
  elements.presence.dataset.state = state;
  elements.presenceStatus.textContent = state.toUpperCase();
  elements.presenceStatus.parentElement.dataset.state = state;
  elements.speechStop.hidden = !speechOutput.isActive();
}

function stopSpeech() {
  if (speechOutput.cancel()) setAssistantState("idle");
}

function addMessage(role, text, label = "", { speak = true } = {}) {
  const article = document.createElement("article");
  article.className = `message ${role === "user" ? "user-message" : "assistant-message"}`;
  if (role !== "user") {
    const avatar = document.createElement("div");
    avatar.className = "avatar-orion";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = data.settings.name.slice(0, 1).toUpperCase();
    article.append(avatar);
  }

  const body = document.createElement("div");
  body.className = "message-body";
  const meta = document.createElement("div");
  meta.className = "message-meta";
  const who = document.createElement("strong");
  who.className = "assistant-name";
  who.textContent = role === "user" ? "YOU" : data.settings.name.toUpperCase();
  const source = document.createElement("span");
  source.textContent = role === "user" ? "THIS DEVICE" : (label || "OFFLINE COMMAND");
  const time = document.createElement("time");
  time.dateTime = new Date().toISOString();
  time.textContent = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  meta.append(who, source, time);

  const bubble = document.createElement("div");
  bubble.className = "message-bubble";
  const paragraph = document.createElement("p");
  paragraph.textContent = text;
  bubble.append(paragraph);
  body.append(meta, bubble);
  article.append(body);
  elements.chat.append(article);
  elements.chat.scrollTop = elements.chat.scrollHeight;
  if (role !== "user" && speak) {
    const queued = speechOutput.speak(text, data.settings.language);
    if (!queued && assistantState === "thinking") setAssistantState("idle");
  }
  return article;
}

function renderItems() {
  const tasks = data.items.filter((item) => item.kind === "task");
  const notes = data.items.filter((item) => item.kind === "note");
  const visible = data.items
    .filter((item) => item.kind === activeFilter)
    .sort((a, b) => b.id - a.id);
  elements.taskCount.textContent = String(tasks.length);
  elements.noteCount.textContent = String(notes.length);
  elements.itemTotal.textContent = String(data.items.length);
  elements.itemList.replaceChildren();
  byId("items-panel").setAttribute("aria-labelledby", activeFilter === "task" ? "tab-tasks" : "tab-notes");
  elements.emptyList.hidden = visible.length > 0;
  if (visible.length === 0) {
    elements.emptyList.innerHTML = `Nothing here yet.<br><span>Try “add ${activeFilter} …”</span>`;
  }

  for (const item of visible) {
    const row = document.createElement("li");
    row.className = `item-row${item.done ? " completed" : ""}`;
    const check = document.createElement("button");
    check.className = "item-check";
    check.type = "button";
    check.dataset.toggleItem = String(item.id);
    check.setAttribute("aria-label", `${item.done ? "Mark incomplete" : "Complete"} ${item.kind} ${item.id}`);
    check.setAttribute("aria-pressed", String(item.done));
    const checkMark = document.createElement("span");
    checkMark.textContent = item.done ? "✓" : "";
    check.append(checkMark);

    const copy = document.createElement("div");
    copy.className = "item-copy";
    const text = document.createElement("p");
    text.textContent = item.text;
    const detail = document.createElement("small");
    detail.textContent = `#${item.id} · ${item.kind.toUpperCase()} · ${new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(item.createdAt))}`;
    copy.append(text, detail);

    const remove = document.createElement("button");
    remove.className = "item-delete";
    remove.type = "button";
    remove.dataset.deleteItem = String(item.id);
    remove.setAttribute("aria-label", `Delete ${item.kind} ${item.id}`);
    remove.textContent = "×";
    row.append(check, copy, remove);
    elements.itemList.append(row);
  }
}

function showHelp() {
  return [
    "Offline commands (English):",
    "• add note Remember the idea",
    "• list notes",
    "• add task Book a table",
    "• list tasks",
    "• complete task #1   ·   delete note #1",
    "• calc (18 + 7) * 3",
    "Your lists and preferences stay in this browser. Other messages use your selected local Ollama model or Gemini when configured."
  ].join("\n");
}

function handleOfflineCommand(command) {
  if (command.type === "help") {
    addMessage("assistant", showHelp());
    return;
  }
  if (command.type === "error") {
    addMessage("assistant", command.message);
    return;
  }
  if (command.type === "calculation") {
    addMessage("assistant", `Result: ${command.result}`);
    return;
  }
  if (command.type === "create") {
    const item = {
      id: nextItemId++,
      kind: command.kind,
      text: command.text,
      done: false,
      createdAt: new Date().toISOString()
    };
    data.items.push(item);
    const saved = persistData();
    renderItems();
    addMessage("assistant", saved
      ? `Saved ${item.kind} #${item.id} on this device.`
      : `Added ${item.kind} #${item.id} for this session only; saved data was not overwritten.`);
    return;
  }
  if (command.type === "list") {
    const selected = data.items.filter((item) => item.kind === command.kind).sort((a, b) => a.id - b.id);
    const response = selected.length
      ? selected.map((item) => `#${item.id} ${item.done ? "✓" : "○"} ${item.text}`).join("\n")
      : `No ${command.kind}s saved yet.`;
    addMessage("assistant", response);
    return;
  }
  if (command.type === "complete" || command.type === "delete") {
    const index = data.items.findIndex((item) => item.id === command.id && item.kind === command.kind);
    if (index < 0) {
      addMessage("assistant", `I couldn't find ${command.kind} #${command.id}. Try “list ${command.kind}s” to see saved items.`);
      return;
    }
    if (command.type === "complete") {
      data.items[index].done = true;
      const saved = persistData();
      renderItems();
      addMessage("assistant", saved
        ? `Marked ${command.kind} #${command.id} complete.`
        : `Marked ${command.kind} #${command.id} complete for this session only; saved data was not overwritten.`);
    } else {
      data.items.splice(index, 1);
      const saved = persistData();
      renderItems();
      addMessage("assistant", saved
        ? `Deleted ${command.kind} #${command.id} from this device.`
        : `Removed ${command.kind} #${command.id} for this session only; saved data was not overwritten.`);
    }
  }
}

function addSources(article, sources) {
  const safeSources = Array.isArray(sources) ? sources.filter((source) => {
    if (!source || typeof source.title !== "string" || typeof source.url !== "string") return false;
    try {
      const url = new URL(source.url);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  }).slice(0, 32) : [];
  if (!safeSources.length) return;

  const list = document.createElement("ul");
  list.className = "source-list";
  for (const source of safeSources) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = source.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = source.title || source.url;
    item.append(link);
    list.append(item);
  }
  const section = document.createElement("div");
  section.className = "message-sources";
  const heading = document.createElement("strong");
  heading.textContent = "Sources";
  section.append(heading, list);
  article.querySelector(".message-bubble").append(section);
}

function updateProviderUi() {
  const useGemini = elements.chatProvider.value === "gemini";
  elements.chatProvider.disabled = paused || activeRequestController !== null;
  elements.providerLabel.textContent = useGemini ? "ONLINE MODEL" : "LOCAL MODEL";
  elements.modelSelect.hidden = useGemini;
  elements.modelSelect.disabled = useGemini || !ollamaAvailable || paused;
  elements.refresh.hidden = useGemini;
  elements.geminiSearchControl.hidden = !useGemini;
  elements.geminiWebSearch.disabled = !useGemini || !geminiConfigured || paused || activeRequestController !== null;
  elements.geminiSearchHelp.textContent = geminiConfigured
    ? "Optional grounding and citations · sends this prompt to Google"
    : "Disabled until a Gemini API key is configured";
  if (useGemini) {
    elements.indicator.className = `connection-indicator ${geminiConfigured ? "available" : "unavailable"}`;
    elements.connection.textContent = geminiConfigured
      ? "Gemini ready · online"
      : geminiStatusError
        ? "Gemini status unavailable · check the local server"
        : "Gemini not configured · add a server API key";
  } else {
    elements.indicator.className = `connection-indicator ${ollamaAvailable ? "available" : "unavailable"}`;
    elements.connection.textContent = ollamaStatusMessage;
    elements.modelSelect.disabled = !ollamaAvailable || paused;
  }
}

async function askLocalModel(message) {
  if (!ollamaAvailable || !elements.modelSelect.value) {
    addMessage("assistant", "No local model is available. Offline commands still work; start Ollama on this device and refresh the model list to use general chat.");
    setNotice("General chat needs a running local Ollama model.", "warning");
    return;
  }

  setAssistantState("thinking");
  const pending = addMessage("assistant", "Waiting for the local model…", "LOCAL MODEL", { speak: false });
  pending.classList.add("pending-message");
  const mark = document.createElement("span");
  mark.className = "pending-mark";
  mark.setAttribute("aria-hidden", "true");
  pending.querySelector(".message-bubble p").prepend(mark);
  activeRequestController = new AbortController();
  elements.send.disabled = true;
  elements.chatProvider.disabled = true;
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        model: elements.modelSelect.value,
        language: data.settings.language
      }),
      signal: activeRequestController.signal
    });
    const result = await response.json();
    pending.remove();
    if (!response.ok) {
      addMessage("assistant", result.message || result.error || "The local model did not respond.", "LOCAL MODEL");
      setNotice(result.message || "The local model request failed.", "warning");
      if (response.status === 503) await refreshModels({ quiet: true });
      return;
    }
    addMessage("assistant", result.reply, "LOCAL MODEL");
    setNotice("");
  } catch (error) {
    pending.remove();
    if (error.name === "AbortError") {
      addMessage("assistant", "The current request was stopped.");
    } else {
      addMessage("assistant", "The ORION server could not be reached. Start it again to use local model chat; offline commands remain available in this tab.");
      setNotice("Local app server unavailable.", "error");
    }
  } finally {
    activeRequestController = null;
    elements.send.disabled = paused;
    elements.chatProvider.disabled = paused;
    if (assistantState === "thinking") setAssistantState("idle");
  }
}

async function askGemini(message) {
  const useWebSearch = elements.geminiWebSearch.checked;
  setAssistantState("thinking");
  const pending = addMessage("assistant", "Waiting for Gemini…", "GEMINI · ONLINE", { speak: false });
  pending.classList.add("pending-message");
  const mark = document.createElement("span");
  mark.className = "pending-mark";
  mark.setAttribute("aria-hidden", "true");
  pending.querySelector(".message-bubble p").prepend(mark);
  activeRequestController = new AbortController();
  elements.send.disabled = true;
  elements.chatProvider.disabled = true;
  elements.geminiWebSearch.disabled = true;
  try {
    const response = await fetch("/api/gemini/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        webSearch: useWebSearch,
        language: data.settings.language
      }),
      signal: activeRequestController.signal
    });
    const result = await response.json();
    pending.remove();
    if (!response.ok) {
      addMessage("assistant", result.message || "Gemini did not return a reply.", "GEMINI · ONLINE");
      setNotice(result.message || "The Gemini request failed.", "warning");
      return;
    }
    const reply = addMessage("assistant", result.reply, useWebSearch
      ? "GEMINI · GOOGLE SEARCH"
      : "GEMINI · ONLINE");
    addSources(reply, result.sources);
    setNotice("");
  } catch (error) {
    pending.remove();
    if (error.name === "AbortError") {
      addMessage("assistant", "The current request was stopped.", "GEMINI · ONLINE");
    } else {
      addMessage("assistant", "The ORION server could not be reached. Start it again to use Gemini; offline commands remain available.", "GEMINI · ONLINE");
      setNotice("Local app server unavailable.", "error");
    }
  } finally {
    activeRequestController = null;
    elements.send.disabled = paused;
    updateProviderUi();
    if (assistantState === "thinking") setAssistantState("idle");
  }
}

async function refreshGeminiStatus() {
  try {
    const response = await fetch("/api/gemini/status", { cache: "no-store" });
    const status = await response.json();
    geminiConfigured = Boolean(response.ok && status.configured);
    geminiStatusError = !response.ok;
  } catch {
    geminiConfigured = false;
    geminiStatusError = true;
  }
  updateProviderUi();
}

function setScreenStatus(message) {
  elements.screenStatus.textContent = message;
}

function isScreenActive() {
  return Boolean(screenStream?.getVideoTracks().some((track) => track.readyState === "live"));
}

function updateScreenControls() {
  const active = isScreenActive();
  elements.screenBadge.hidden = !active;
  elements.screenPreview.hidden = !active;
  elements.screenEmpty.hidden = active;
  elements.screenShare.disabled = paused || active || elements.screenShare.dataset.requesting === "true";
  elements.screenStop.disabled = !active;
  elements.screenAnalyze.disabled = !active || paused || Boolean(screenRequestController);
}

function stopScreenShare(message = "Screen sharing is off.") {
  screenGeneration += 1;
  const stream = screenStream;
  screenStream = null;
  const analysisPending = Boolean(screenRequestController);
  if (screenRequestController) screenRequestController.abort();
  if (stream) {
    for (const track of stream.getTracks()) {
      track.onended = null;
      track.stop();
    }
  }
  elements.screenPreview.pause();
  elements.screenPreview.srcObject = null;
  elements.screenShare.dataset.requesting = "false";
  setScreenStatus(analysisPending
    ? "Screen sharing stopped and preview cleared. Analysis was canceled; a frame already delivered to Ollama cannot be recalled."
    : message);
  updateScreenControls();
}

async function startScreenShare() {
  if (paused || isScreenActive()) return;
  if (!window.isSecureContext) {
    setScreenStatus("Screen sharing needs a secure browser context. Open this app through localhost to continue.");
    return;
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== "function") {
    setScreenStatus("This browser does not support screen sharing. You can continue using chat and offline commands.");
    return;
  }

  const generation = ++screenGeneration;
  elements.screenShare.dataset.requesting = "true";
  setScreenStatus("Choose a screen, window, or tab in your browser’s permission dialog.");
  updateScreenControls();
  let capture;
  try {
    capture = navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  } catch {
    elements.screenShare.dataset.requesting = "false";
    setScreenStatus("The browser could not start screen sharing. Check its screen-capture support and permissions.");
    updateScreenControls();
    return;
  }

  try {
    const stream = await capture;
    if (paused || generation !== screenGeneration) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    if (stream.getVideoTracks().length === 0) {
      stream.getTracks().forEach((track) => track.stop());
      elements.screenShare.dataset.requesting = "false";
      setScreenStatus("The browser did not provide a video track. No screen was shared.");
      updateScreenControls();
      return;
    }

    screenStream = stream;
    for (const track of stream.getTracks()) {
      track.onended = () => {
        if (screenStream === stream) stopScreenShare("Screen sharing ended. Start a new share when you are ready.");
      };
    }
    elements.screenPreview.srcObject = stream;
    elements.screenShare.dataset.requesting = "false";
    setScreenStatus("Screen shared in a local preview. Nothing is sent until you choose Analyze current frame.");
    updateScreenControls();
    elements.screenPreview.play().catch(() => {
      if (screenStream === stream) {
        setScreenStatus("Screen is shared. If the preview is blank, check the browser’s playback settings.");
      }
    });
  } catch (error) {
    if (generation !== screenGeneration) return;
    elements.screenShare.dataset.requesting = "false";
    setScreenStatus(error?.name === "NotAllowedError"
      ? "Screen sharing was not allowed or was canceled. Nothing was sent."
      : "Screen sharing could not start. Check browser permissions and try again.");
    updateScreenControls();
  }
}

async function analyzeScreenFrame() {
  if (paused || !isScreenActive() || screenRequestController) return;
  if (!ollamaAvailable || !elements.modelSelect.value) {
    setScreenStatus("No local Ollama model is available. Start Ollama and choose a model before analyzing a frame.");
    return;
  }

  const video = elements.screenPreview;
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth || !video.videoHeight) {
    setScreenStatus("The screen preview is not ready yet. Wait for it to appear, then try again.");
    return;
  }

  let image = "";
  let pending = null;
  let canvas = null;
  const controller = new AbortController();
  screenRequestController = controller;
  updateScreenControls();
  setAssistantState("thinking");
  setScreenStatus("Capturing one still frame for this request…");
  pending = addMessage("assistant", "Preparing a single screen frame for local analysis…", "SCREEN CONTEXT", { speak: false });
  pending.classList.add("pending-message");
  const mark = document.createElement("span");
  mark.className = "pending-mark";
  mark.setAttribute("aria-hidden", "true");
  pending.querySelector(".message-bubble p").prepend(mark);

  try {
    const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
    canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Canvas is unavailable.");
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    image = canvas.toDataURL("image/jpeg", 0.65);
    while (image.length > 1_850_000 && Math.max(canvas.width, canvas.height) > 320) {
      canvas.width = Math.max(1, Math.floor(canvas.width * 0.82));
      canvas.height = Math.max(1, Math.floor(canvas.height * 0.82));
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      image = canvas.toDataURL("image/jpeg", 0.65);
    }
    if (image.length > 1_850_000) {
      image = canvas.toDataURL("image/jpeg", 0.45);
    }
    if (!image.startsWith("data:image/jpeg;base64,") || image.length > 1_850_000) {
      throw new Error("This frame could not be compressed to the local request size limit. Try sharing a smaller window.");
    }

    const response = await fetch("/api/vision", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: elements.modelSelect.value,
        prompt: elements.screenPrompt.value.trim() || "Describe what is visible in this screen frame. Explain visible interface elements and note uncertainty.",
        mimeType: "image/jpeg",
        image: image.slice("data:image/jpeg;base64,".length)
      }),
      signal: controller.signal,
      cache: "no-store"
    });
    const result = await response.json();
    pending.remove();
    pending = null;
    if (!response.ok) {
      setScreenStatus(result.message || "The local vision model did not analyze this frame.");
      return;
    }
    if (typeof result.reply !== "string" || !result.reply.trim()) {
      setScreenStatus("Ollama returned no usable analysis. No response was generated by ORION.");
      return;
    }
    addMessage("assistant", result.reply, "SCREEN CONTEXT · LOCAL MODEL");
    setScreenStatus("Analysis complete. This one frame was sent to the selected local Ollama model.");
  } catch (error) {
    pending?.remove();
    if (error.name === "AbortError") {
      if (isScreenActive()) setScreenStatus("Screen analysis was canceled. No further frame will be sent.");
    } else {
      setScreenStatus(error.message || "The local screen analysis request failed. Check Ollama and try again.");
    }
  } finally {
    image = "";
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    if (screenRequestController === controller) screenRequestController = null;
    updateScreenControls();
    if (assistantState === "thinking") setAssistantState("idle");
  }
}

async function refreshModels({ quiet = false } = {}) {
  if (modelRefreshBusy) return;
  modelRefreshBusy = true;
  elements.refresh.disabled = true;
  elements.modelSelect.disabled = true;
  if (!quiet) {
    ollamaStatusMessage = "Checking Ollama…";
    elements.connection.textContent = ollamaStatusMessage;
    elements.indicator.className = "connection-indicator";
    elements.modelSelect.replaceChildren(new Option("Checking models…", ""));
  }
  try {
    const response = await fetch("/api/models", { cache: "no-store" });
    const result = await response.json();
    ollamaAvailable = Boolean(response.ok && result.available && result.models?.length);
    ollamaStatusMessage = ollamaAvailable
      ? `${result.models.length} local model${result.models.length === 1 ? "" : "s"} ready`
      : result.message || "No local models available";
    elements.modelSelect.replaceChildren();
    if (ollamaAvailable) {
      for (const model of result.models) elements.modelSelect.add(new Option(model.name, model.name));
      elements.modelSelect.disabled = paused;
      setNotice("");
    } else {
      elements.modelSelect.add(new Option("No installed model", ""));
      elements.modelSelect.disabled = true;
      if (!quiet) setNotice(result.message || "Offline commands work without Ollama.", "warning");
    }
    updateProviderUi();
  } catch {
    ollamaAvailable = false;
    ollamaStatusMessage = "ORION server unavailable";
    elements.modelSelect.replaceChildren(new Option("Local server unavailable", ""));
    elements.modelSelect.disabled = true;
    if (!quiet) setNotice("The app server is unavailable. Offline commands in this tab still work.", "error");
    updateProviderUi();
  } finally {
    modelRefreshBusy = false;
    elements.refresh.disabled = false;
  }
}

function setPaused(value) {
  paused = value;
  stopSpeech();
  setAssistantState("idle");
  elements.pauseLabel.textContent = paused ? "Resume assistant" : "Pause assistant";
  elements.pause.setAttribute("aria-pressed", String(paused));
  elements.composer.classList.toggle("is-paused", paused);
  elements.input.disabled = paused;
  elements.send.disabled = paused || activeRequestController !== null;
  elements.mic.disabled = paused;
  if (ollamaAvailable) elements.modelSelect.disabled = paused;
  elements.chatProvider.disabled = paused || activeRequestController !== null;
  elements.geminiWebSearch.disabled = paused || !geminiConfigured || elements.chatProvider.value !== "gemini";
  if (recognizing && paused && speechRecognition) speechRecognition.stop();
  if (paused && activeRequestController) activeRequestController.abort();
  if (paused) {
    stopScreenShare("Assistant paused. Screen sharing stopped and the local preview was cleared.");
    if (screenRequestController) screenRequestController.abort();
  } else {
    updateScreenControls();
  }
  setNotice(paused ? "Assistant paused. Notes and tasks remain available to view." : "Assistant resumed.");
}

function createSpeechRecognition() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    setNotice("Speech input is not supported by this browser. You can still type commands.", "warning");
    return;
  }
  speechRecognition = new Recognition();
  speechRecognition.lang = data.settings.language === "ar" ? "ar" : data.settings.language === "es" ? "es" : "en-US";
  speechRecognition.interimResults = false;
  speechRecognition.maxAlternatives = 1;
  speechRecognition.onstart = () => {
    recognizing = true;
    stopSpeech();
    setAssistantState("listening");
    elements.mic.classList.add("listening");
    elements.micLabel.textContent = "LISTENING · STOP";
    elements.mic.setAttribute("aria-label", "Stop speech input");
    setNotice("Microphone active. Speak now; recognized text will not be sent until you press Send.", "warning");
  };
  speechRecognition.onresult = (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript;
    if (typeof transcript === "string" && transcript.trim()) {
      elements.input.value = transcript.trim().slice(0, 4000);
      elements.input.focus();
      setNotice("Speech captured. Review the text, then press Send when ready.");
    }
  };
  speechRecognition.onerror = (event) => {
    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
      setNotice("Microphone permission was not granted. Change it in your browser settings if you want to try again.", "warning");
    } else if (event.error !== "aborted") {
      setNotice(`Speech input stopped (${event.error || "recognition error"}).`, "warning");
    }
  };
  speechRecognition.onend = () => {
    recognizing = false;
    if (assistantState === "listening") setAssistantState("idle");
    elements.mic.classList.remove("listening");
    elements.micLabel.textContent = "SPEECH INPUT";
    elements.mic.setAttribute("aria-label", "Start speech input");
  };
}

elements.composer.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (activeRequestController) {
    setNotice("Wait for the current local model reply before sending another message.", "warning");
    return;
  }
  if (paused) {
    setNotice("Assistant is paused. Resume it before sending.", "warning");
    return;
  }
  const text = elements.input.value.trim();
  if (!text) {
    elements.input.focus();
    return;
  }
  if (text.length > 4000) {
    setNotice("Keep messages under 4,000 characters.", "warning");
    return;
  }
  stopSpeech();
  setAssistantState("idle");
  elements.input.value = "";
  setNotice("");
  addMessage("user", text);
  const command = parseOfflineCommand(text);
  if (command) {
    handleOfflineCommand(command);
    return;
  }
  if (elements.chatProvider.value === "gemini") await askGemini(text);
  else await askLocalModel(text);
});

elements.input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    elements.composer.requestSubmit();
  }
});

document.querySelectorAll(".suggestion").forEach((button) => {
  button.addEventListener("click", () => {
    elements.input.value = button.dataset.command;
    elements.input.focus();
  });
});

document.querySelectorAll(".list-tab").forEach((button) => {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.filter;
    document.querySelectorAll(".list-tab").forEach((tab) => {
      const selected = tab === button;
      tab.classList.toggle("active", selected);
      tab.setAttribute("aria-selected", String(selected));
    });
    renderItems();
  });
});

elements.itemList.addEventListener("click", (event) => {
  const toggleButton = event.target.closest("[data-toggle-item]");
  const deleteButton = event.target.closest("[data-delete-item]");
  if (toggleButton) {
    const item = data.items.find((candidate) => candidate.id === Number(toggleButton.dataset.toggleItem));
    if (!item) return;
    item.done = !item.done;
    persistData();
    renderItems();
  }
  if (deleteButton) {
    const item = data.items.find((candidate) => candidate.id === Number(deleteButton.dataset.deleteItem));
    if (!item || !window.confirm(`Delete ${item.kind} #${item.id} from this browser?`)) return;
    data.items = data.items.filter((candidate) => candidate.id !== item.id);
    persistData();
    renderItems();
  }
});

elements.refresh.addEventListener("click", () => refreshModels());
elements.chatProvider.addEventListener("change", () => {
  updateProviderUi();
  if (elements.chatProvider.value === "gemini" && !geminiConfigured) {
    setNotice("Gemini is not configured. Set GEMINI_API_KEY in the server environment and restart ORION.", "warning");
  } else {
    setNotice("");
  }
});
elements.pause.addEventListener("click", () => setPaused(!paused));
elements.speechStop.addEventListener("click", stopSpeech);
elements.screenShare.addEventListener("click", () => startScreenShare());
elements.screenStop.addEventListener("click", () => stopScreenShare());
elements.screenAnalyze.addEventListener("click", () => analyzeScreenFrame());
elements.clear.addEventListener("click", () => {
  if (!window.confirm("Clear all ORION notes, tasks, and preferences stored in this browser? This cannot be undone.")) return;
  if (!localStore.clear()) {
    setNotice("Browser storage could not be cleared. Remove this site’s data in browser settings.", "error");
    return;
  }
  invalidStoredData = false;
  storageAvailable = true;
  speechOutput.setEnabled(false);
  setAssistantState("idle");
  data = structuredClone(DEFAULT_DATA);
  nextItemId = 1;
  activeFilter = "task";
  document.querySelectorAll(".list-tab").forEach((tab) => {
    const selected = tab.dataset.filter === "task";
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-selected", String(selected));
  });
  elements.chat.replaceChildren();
  addMessage("assistant", "Your local notes, tasks, and preferences have been cleared from this browser. Offline commands are ready.");
  updateAssistantName();
  renderItems();
  elements.storageWarning.hidden = true;
  elements.savedLabel.textContent = "SAVED ON THIS DEVICE";
  elements.saveState.textContent = "LOCAL STORAGE";
  setNotice("Local data cleared.");
});

elements.mic.addEventListener("click", () => {
  if (paused) return;
  if (!speechRecognition) createSpeechRecognition();
  if (!speechRecognition) return;
  if (recognizing) {
    speechRecognition.stop();
    return;
  }
  try {
    speechRecognition.start();
  } catch {
    setNotice("Speech input could not start. Wait a moment and try again.", "warning");
  }
});

byId("settings-open").addEventListener("click", () => {
  byId("assistant-name").value = data.settings.name;
  byId("assistant-language").value = data.settings.language;
  elements.speechOutputSetting.checked = data.settings.speakReplies && speechOutput.supported;
  elements.speechOutputSetting.disabled = !speechOutput.supported;
  byId("speech-output-help").textContent = speechOutput.supported
    ? "Voice, processing, and offline behavior depend on your browser and operating system. ORION cannot guarantee speech is processed offline. Use Stop voice to cancel current speech immediately."
    : "This browser does not support speech output. When available, voice, processing, and offline behavior depend on the browser and operating system.";
  elements.settingsDialog.showModal();
});
byId("safety-open").addEventListener("click", () => elements.safetyDialog.showModal());
document.querySelectorAll("[data-close-dialog]").forEach((button) => {
  button.addEventListener("click", () => button.closest("dialog").close());
});
elements.settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = byId("assistant-name").value.trim();
  const language = byId("assistant-language").value;
  if (!name || name.length > 28 || !["en", "es", "ar"].includes(language)) return;
  speechOutput.cancel();
  const speakReplies = elements.speechOutputSetting.checked && speechOutput.supported;
  speechOutput.setEnabled(speakReplies);
  data.settings = { name, language, speakReplies };
  const saved = persistData();
  updateAssistantName();
  elements.settingsDialog.close();
  if (saved) setNotice("Preferences saved on this device.");
  else setNotice("Preferences changed for this session only; saved data was not overwritten.", "warning");
});

document.querySelectorAll("dialog").forEach((dialog) => {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
});

window.addEventListener("message", (event) => {
  if (event.origin !== window.location.origin || event.source !== window.opener) return;
  const message = event.data;
  if (!message || message.type !== "orion-reviewed-transcript" ||
      typeof message.transcript !== "string" || message.transcript.length > 4000) return;
  const transcript = message.transcript.trim();
  if (!transcript) return;
  elements.input.value = transcript;
  elements.input.focus();
  setNotice("Reviewed speech text is ready. Check it, then press Send when you choose.", "warning");
});

updateClock();
setInterval(updateClock, 30000);
updateAssistantName();
setAssistantState("idle");
renderItems();
if (invalidStoredData) {
  elements.storageWarning.hidden = false;
  elements.savedLabel.textContent = "NOT OVERWRITTEN";
  elements.saveState.textContent = "PROTECTED DATA";
  elements.saveState.title = "Saving is paused to protect unreadable saved data.";
  setNotice("Saved data could not be read. Saving is paused until you explicitly clear local data.", "warning");
} else if (!storageAvailable) {
  elements.saveState.textContent = "SESSION ONLY";
  elements.savedLabel.textContent = "NOT PERSISTED";
  elements.saveState.title = "Browser storage is unavailable; changes may not persist.";
  setNotice("Browser storage is unavailable. Notes and preferences may not persist after closing this tab.", "warning");
}
refreshModels();
refreshGeminiStatus();
updateScreenControls();
if (window.opener && window.opener !== window) {
  window.opener.postMessage({ type: "orion-assistant-ready" }, window.location.origin);
}
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {
    setNotice("Offline app caching could not be enabled in this browser.", "warning");
  }));
}
