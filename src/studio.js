import * as THREE from "three";
import { getSpeechRecognitionConstructor, getUpcomingBeats, getVideoMimeType, supportsLocalImage } from "./studio-capabilities.js";

const byId = (id) => document.getElementById(id);
const sceneStage = byId("scene-stage");
const sceneStatus = byId("scene-status");
const gameCanvas = byId("game-canvas");
const gameContext = gameCanvas.getContext("2d");
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function setStatus(element, message, kind = "") {
  element.textContent = message;
  element.dataset.kind = kind;
}

let renderer = null;
let scene = null;
let camera = null;
let coreGroup = null;
let coreMaterial = null;
let sceneMode = true;
let dragging = false;
let lastPointer = { x: 0, y: 0 };

function makeSignalScene() {
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x080b17, 1);
    renderer.domElement.setAttribute("aria-hidden", "true");
    sceneStage.append(renderer.domElement);

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080b17);
    scene.fog = new THREE.FogExp2(0x080b17, 0.055);
    camera = new THREE.PerspectiveCamera(42, 1, 0.1, 80);
    camera.position.set(0, 0.3, 6.7);

    scene.add(new THREE.AmbientLight(0x8691ca, 1.2));
    const keyLight = new THREE.PointLight(0x81e8f4, 25, 16);
    keyLight.position.set(3.2, 2.4, 4);
    scene.add(keyLight);
    const violetLight = new THREE.PointLight(0xa58bff, 18, 12);
    violetLight.position.set(-3, -1.7, 2);
    scene.add(violetLight);

    coreGroup = new THREE.Group();
    scene.add(coreGroup);
    coreMaterial = new THREE.MeshStandardMaterial({
      color: 0x80e5ee,
      metalness: 0.48,
      roughness: 0.25,
      emissive: 0x174d60,
      emissiveIntensity: 1.15
    });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.94, 4), coreMaterial);
    coreGroup.add(core);
    const shell = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.05, 2),
      new THREE.MeshBasicMaterial({ color: 0x9e8dff, wireframe: true, transparent: true, opacity: 0.2 })
    );
    coreGroup.add(shell);

    const ringA = new THREE.Mesh(
      new THREE.TorusGeometry(1.46, 0.012, 8, 160),
      new THREE.MeshBasicMaterial({ color: 0x7de8f2, transparent: true, opacity: 0.82 })
    );
    ringA.rotation.x = 0.92;
    ringA.rotation.y = 0.32;
    coreGroup.add(ringA);
    const ringB = new THREE.Mesh(
      new THREE.TorusGeometry(1.78, 0.007, 6, 160),
      new THREE.MeshBasicMaterial({ color: 0xb5a6ff, transparent: true, opacity: 0.57 })
    );
    ringB.rotation.x = -0.5;
    ringB.rotation.y = 0.82;
    coreGroup.add(ringB);
    const center = new THREE.Mesh(
      new THREE.SphereGeometry(0.23, 24, 18),
      new THREE.MeshBasicMaterial({ color: 0xf1ffff })
    );
    coreGroup.add(center);

    const particlePositions = new Float32Array(540);
    for (let i = 0; i < particlePositions.length; i += 3) {
      const radius = 2.5 + Math.random() * 5.5;
      const angle = Math.random() * Math.PI * 2;
      const height = (Math.random() - 0.5) * 8;
      particlePositions[i] = Math.cos(angle) * radius;
      particlePositions[i + 1] = height;
      particlePositions[i + 2] = Math.sin(angle) * radius - 1.4;
    }
    const starsGeometry = new THREE.BufferGeometry();
    starsGeometry.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
    const stars = new THREE.Points(
      starsGeometry,
      new THREE.PointsMaterial({ color: 0xcdd8ff, size: 0.024, transparent: true, opacity: 0.78 })
    );
    scene.add(stars);

    const resize = () => {
      const width = Math.max(1, sceneStage.clientWidth);
      const height = Math.max(1, sceneStage.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    if ("ResizeObserver" in window) new ResizeObserver(resize).observe(sceneStage);
    else window.addEventListener("resize", resize);
    resize();

    const draw = (time) => {
      if (!prefersReducedMotion && !dragging) {
        coreGroup.rotation.y += 0.0015;
        coreGroup.rotation.x = Math.sin(time * 0.00022) * 0.1;
      }
      renderer.render(scene, camera);
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
    setStatus(sceneStatus, "Three.js scene ready · drag to orbit.", "success");

    renderer.domElement.addEventListener("pointerdown", (event) => {
      dragging = true;
      lastPointer = { x: event.clientX, y: event.clientY };
      renderer.domElement.setPointerCapture(event.pointerId);
    });
    renderer.domElement.addEventListener("pointermove", (event) => {
      if (!dragging) return;
      coreGroup.rotation.y += (event.clientX - lastPointer.x) * 0.008;
      coreGroup.rotation.x += (event.clientY - lastPointer.y) * 0.008;
      lastPointer = { x: event.clientX, y: event.clientY };
    });
    const releasePointer = () => { dragging = false; };
    renderer.domElement.addEventListener("pointerup", releasePointer);
    renderer.domElement.addEventListener("pointercancel", releasePointer);
    renderer.domElement.addEventListener("lostpointercapture", releasePointer);
  } catch {
    setStatus(sceneStatus, "WebGL could not start here. The 2D Orbital run game and other local tools remain available.", "warning");
  }
}

function setSpatialMode(nextSceneMode) {
  sceneMode = nextSceneMode;
  if (sceneMode && game.active) {
    game.active = false;
    game.keys.clear();
    game.touch.clear();
    byId("game-start").disabled = false;
    byId("game-start").textContent = "Start new run";
    byId("game-instructions").textContent = "Your run was paused when you left the game. Start a new run when you are ready.";
  }
  byId("scene-mode").classList.toggle("is-active", sceneMode);
  byId("scene-mode").setAttribute("aria-pressed", String(sceneMode));
  byId("game-mode").classList.toggle("is-active", !sceneMode);
  byId("game-mode").setAttribute("aria-pressed", String(!sceneMode));
  sceneStage.hidden = !sceneMode;
  byId("scene-controls").hidden = !sceneMode;
  byId("game-stage").hidden = sceneMode;
  byId("game-controls").hidden = sceneMode;
  if (!sceneMode) {
    drawGame();
    setStatus(sceneStatus, "Orbital run · collect six sparks. Arrow keys, WASD, or touch controls.");
  } else if (renderer) {
    setStatus(sceneStatus, "Three.js scene ready · drag to orbit.", "success");
  }
}

byId("scene-mode").addEventListener("click", () => setSpatialMode(true));
byId("game-mode").addEventListener("click", () => setSpatialMode(false));
byId("core-energy").addEventListener("input", (event) => {
  const energy = Number(event.currentTarget.value);
  byId("energy-value").value = `${energy}%`;
  byId("energy-value").textContent = `${energy}%`;
  if (coreGroup && coreMaterial) {
    coreGroup.scale.setScalar(0.88 + energy / 100 * 0.23);
    coreMaterial.emissiveIntensity = 0.35 + energy / 100 * 1.35;
  }
});
makeSignalScene();

const game = {
  player: { x: 105, y: 210, radius: 11 },
  spark: { x: 530, y: 160, radius: 8 },
  hazards: [{ x: 310, y: 105, radius: 15 }, { x: 455, y: 310, radius: 19 }, { x: 655, y: 175, radius: 13 }],
  score: 0,
  active: false,
  startAt: 0,
  previousAt: 0,
  keys: new Set(),
  touch: new Set(),
  frame: 0
};

function placeSpark() {
  const w = gameCanvas.width;
  const h = gameCanvas.height;
  let next;
  do {
    next = { x: 52 + Math.random() * (w - 104), y: 56 + Math.random() * (h - 112), radius: 8 };
  } while (Math.hypot(next.x - game.player.x, next.y - game.player.y) < 120);
  game.spark = next;
}

function drawGame() {
  if (!gameContext) {
    setStatus(sceneStatus, "This browser cannot create a 2D canvas for the game.", "error");
    return;
  }
  const ctx = gameContext;
  const w = gameCanvas.width;
  const h = gameCanvas.height;
  const backdrop = ctx.createLinearGradient(0, 0, w, h);
  backdrop.addColorStop(0, "#11132a");
  backdrop.addColorStop(1, "#080d19");
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(132, 156, 205, .09)";
  ctx.lineWidth = 1;
  for (let x = 25; x < w; x += 40) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let y = 20; y < h; y += 40) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  for (let i = 0; i < 38; i += 1) {
    const x = (i * 193 + 37) % w;
    const y = (i * 127 + 19) % h;
    ctx.fillStyle = "rgba(204, 221, 255, .55)";
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.save();
  ctx.shadowBlur = 18;
  ctx.shadowColor = "#6fe8f3";
  ctx.strokeStyle = "#8ff1f4";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(game.spark.x, game.spark.y, game.spark.radius + Math.sin(game.frame / 9) * 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(125, 232, 242, .24)";
  ctx.fill();
  ctx.restore();
  for (const hazard of game.hazards) {
    ctx.save();
    ctx.shadowBlur = 14;
    ctx.shadowColor = "#ff947f";
    ctx.fillStyle = "rgba(255, 139, 120, .82)";
    ctx.beginPath();
    for (let point = 0; point < 8; point += 1) {
      const angle = point / 8 * Math.PI * 2 + game.frame * 0.003;
      const radius = hazard.radius * (point % 2 ? 0.72 : 1);
      const x = hazard.x + Math.cos(angle) * radius;
      const y = hazard.y + Math.sin(angle) * radius;
      if (point === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const p = game.player;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.shadowBlur = 19;
  ctx.shadowColor = "#b9a7ff";
  ctx.fillStyle = "#e3d9ff";
  ctx.strokeStyle = "#b8a5ff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(18, 0);
  ctx.lineTo(-11, -10);
  ctx.lineTo(-6, 0);
  ctx.lineTo(-11, 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  game.frame += 1;
}

function finishGame(message) {
  game.active = false;
  byId("game-start").disabled = false;
  byId("game-start").textContent = "Play again";
  byId("game-instructions").textContent = message;
  setStatus(sceneStatus, message, game.score >= 6 ? "success" : "warning");
}

function gameLoop(now) {
  if (!game.active) return;
  const dt = Math.min(0.05, (now - (game.previousAt || now)) / 1000);
  game.previousAt = now;
  const directions = new Set([...game.keys, ...game.touch]);
  const dx = Number(directions.has("right")) - Number(directions.has("left"));
  const dy = Number(directions.has("down")) - Number(directions.has("up"));
  if (dx || dy) {
    const scale = 210 * dt / Math.hypot(dx, dy);
    game.player.x = Math.max(18, Math.min(gameCanvas.width - 22, game.player.x + dx * scale));
    game.player.y = Math.max(18, Math.min(gameCanvas.height - 18, game.player.y + dy * scale));
  }
  if (Math.hypot(game.player.x - game.spark.x, game.player.y - game.spark.y) < 25) {
    game.score += 1;
    byId("game-score").textContent = String(game.score);
    if (game.score >= 6) {
      byId("game-time").textContent = "COMPLETE";
      drawGame();
      finishGame("Run complete · six sparks collected. Play again whenever you like.");
      return;
    }
    placeSpark();
  }
  if (game.hazards.some((hazard) =>
    Math.hypot(game.player.x - hazard.x, game.player.y - hazard.y) < hazard.radius + game.player.radius
  )) {
    drawGame();
    finishGame(`Hazard hit · ${game.score} of 6 sparks. Play again and steer around the coral markers.`);
    return;
  }
  const elapsed = (now - game.startAt) / 1000;
  const remaining = Math.max(0, 30 - elapsed);
  byId("game-time").textContent = `${Math.ceil(remaining)} SEC`;
  if (remaining <= 0) {
    drawGame();
    finishGame(`Time is up · ${game.score} of 6 sparks. Play again and try a different route.`);
    return;
  }
  drawGame();
  game.frame = Math.floor(now / 16);
  requestAnimationFrame(gameLoop);
}

byId("game-start").addEventListener("click", () => {
  game.player = { x: 105, y: 210, radius: 11 };
  game.score = 0;
  game.active = true;
  game.startAt = performance.now();
  game.previousAt = game.startAt;
  game.keys.clear();
  game.touch.clear();
  byId("game-score").textContent = "0";
  byId("game-time").textContent = "30 SEC";
  byId("game-start").disabled = true;
  byId("game-start").textContent = "Run in progress";
  byId("game-instructions").textContent = "Collect the cyan sparks and steer clear of the coral hazards.";
  setStatus(sceneStatus, "Run started · collect six sparks before the 30-second timer ends.");
  placeSpark();
  drawGame();
  requestAnimationFrame(gameLoop);
});

const movementKeys = new Map([
  ["ArrowUp", "up"], ["w", "up"], ["W", "up"],
  ["ArrowLeft", "left"], ["a", "left"], ["A", "left"],
  ["ArrowDown", "down"], ["s", "down"], ["S", "down"],
  ["ArrowRight", "right"], ["d", "right"], ["D", "right"]
]);
window.addEventListener("keydown", (event) => {
  const direction = movementKeys.get(event.key);
  if (!direction || !game.active || sceneMode) return;
  event.preventDefault();
  game.keys.add(direction);
});
window.addEventListener("keyup", (event) => {
  const direction = movementKeys.get(event.key);
  if (direction) game.keys.delete(direction);
});
window.addEventListener("blur", () => {
  game.keys.clear();
  game.touch.clear();
});
document.querySelectorAll("[data-move]").forEach((button) => {
  const direction = button.dataset.move;
  const start = (event) => {
    event.preventDefault();
    game.touch.add(direction);
    button.setPointerCapture?.(event.pointerId);
  };
  const stop = () => game.touch.delete(direction);
  button.addEventListener("pointerdown", start);
  button.addEventListener("pointerup", stop);
  button.addEventListener("pointercancel", stop);
  button.addEventListener("lostpointercapture", stop);
});
drawGame();

const musicConsole = document.querySelector(".sound-console");
let audioContext = null;
let masterGain = null;
let musicTimer = null;
let musicStep = 0;
const scaleHz = [261.63, 329.63, 392, 493.88, 392, 329.63, 293.66, 349.23, 440, 523.25, 440, 349.23];

function setMusicVolume() {
  const value = Number(byId("music-volume").value);
  byId("volume-value").value = `${value}%`;
  byId("volume-value").textContent = `${value}%`;
  if (masterGain && audioContext) {
    masterGain.gain.setTargetAtTime(value / 100 * 0.6, audioContext.currentTime, 0.035);
  }
}

function playTone(frequency, startAt, length, type = "sine", level = 0.3) {
  if (!audioContext || !masterGain) return;
  const oscillator = audioContext.createOscillator();
  const envelope = audioContext.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, startAt);
  envelope.gain.setValueAtTime(0.0001, startAt);
  envelope.gain.exponentialRampToValueAtTime(level, startAt + 0.025);
  envelope.gain.exponentialRampToValueAtTime(0.0001, startAt + length);
  oscillator.connect(envelope);
  envelope.connect(masterGain);
  oscillator.start(startAt);
  oscillator.stop(startAt + length + 0.03);
}

function scheduleMusic() {
  if (!audioContext || audioContext.state !== "running") return;
  const window = getUpcomingBeats(scheduleMusic.nextAt, audioContext.currentTime);
  for (const at of window.beats) {
    const note = scaleHz[musicStep % scaleHz.length];
    playTone(note, at, 0.22, "sine", 0.27);
    if (musicStep % 3 === 0) playTone(note / 2, at, 0.58, "triangle", 0.13);
    if (musicStep % 4 === 2) playTone(note * 1.5, at + 0.04, 0.16, "sine", 0.08);
    musicStep += 1;
  }
  scheduleMusic.nextAt = window.nextAt;
}

async function startMusic() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) {
    setStatus(byId("music-status"), "Web Audio is not supported in this browser. No sound was started.", "warning");
    return;
  }
  if (audioContext) return;
  try {
    audioContext = new AudioContext();
    masterGain = audioContext.createGain();
    masterGain.gain.value = Number(byId("music-volume").value) / 100 * 0.6;
    masterGain.connect(audioContext.destination);
    await audioContext.resume();
    musicStep = 0;
    scheduleMusic.nextAt = audioContext.currentTime + 0.05;
    scheduleMusic();
    musicTimer = window.setInterval(scheduleMusic, 60);
    musicConsole.classList.add("is-playing");
    setStatus(byId("music-status"), "Playing a procedural oscillator sequence · local Web Audio.", "success");
    byId("music-start").disabled = true;
  } catch (error) {
    await audioContext?.close().catch(() => {});
    audioContext = null;
    masterGain = null;
    setStatus(byId("music-status"), "Audio could not start. Check browser audio support and try again.", "error");
  }
}

async function stopMusic() {
  if (musicTimer !== null) window.clearInterval(musicTimer);
  musicTimer = null;
  musicConsole.classList.remove("is-playing");
  byId("music-start").disabled = false;
  if (!audioContext) {
    setStatus(byId("music-status"), "Stopped · nothing is playing.");
    return;
  }
  const context = audioContext;
  const gain = masterGain;
  audioContext = null;
  masterGain = null;
  try {
    gain?.gain.setTargetAtTime(0.0001, context.currentTime, 0.025);
    await context.close();
    setStatus(byId("music-status"), "Stopped · audio context closed.", "success");
  } catch {
    setStatus(byId("music-status"), "Audio stopped. The browser could not close its audio context.", "warning");
  }
}

byId("music-start").addEventListener("click", startMusic);
byId("music-stop").addEventListener("click", stopMusic);
byId("music-volume").addEventListener("input", setMusicVolume);
setMusicVolume();
window.addEventListener("pagehide", () => { void stopMusic(); });

const imageCanvas = byId("image-canvas");
const imageContext = imageCanvas.getContext("2d");
let selectedImage = null;
let editedImageUrl = null;

function drawEditedImage() {
  if (!selectedImage || !imageContext) return;
  if (editedImageUrl) URL.revokeObjectURL(editedImageUrl);
  editedImageUrl = null;
  byId("image-download-link").hidden = true;
  const brightness = Number(byId("image-brightness").value);
  const contrast = Number(byId("image-contrast").value);
  imageContext.clearRect(0, 0, imageCanvas.width, imageCanvas.height);
  imageContext.filter = `brightness(${brightness}%) contrast(${contrast}%)`;
  imageContext.drawImage(selectedImage.bitmap, 0, 0, imageCanvas.width, imageCanvas.height);
  imageContext.filter = "none";
  byId("brightness-value").value = `${brightness}%`;
  byId("brightness-value").textContent = `${brightness}%`;
  byId("contrast-value").value = `${contrast}%`;
  byId("contrast-value").textContent = `${contrast}%`;
}

function enableImageControls(enabled) {
  byId("image-brightness").disabled = !enabled;
  byId("image-contrast").disabled = !enabled;
  byId("image-reset").disabled = !enabled;
  byId("image-download").disabled = !enabled;
  byId("motion-source").querySelector('option[value="image"]').disabled = !enabled;
}

function releaseSelectedImage() {
  selectedImage?.bitmap?.close?.();
  selectedImage = null;
}

byId("image-file").addEventListener("change", async (event) => {
  const file = event.currentTarget.files?.[0];
  if (!file) return;
  if (!supportsLocalImage(file) && file.size <= 20 * 1024 * 1024) {
    setStatus(byId("image-status"), "This image format is not supported. Choose a PNG, JPEG, WebP, GIF, BMP, or AVIF file.", "error");
    event.currentTarget.value = "";
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    setStatus(byId("image-status"), "This image is over the 20 MB local processing limit. Choose a smaller file.", "error");
    event.currentTarget.value = "";
    return;
  }
  setStatus(byId("image-status"), "Reading image locally…");
  try {
    if (typeof createImageBitmap !== "function") throw new Error("Image decoding is unavailable in this browser.");
    const bitmap = await createImageBitmap(file);
    if (!bitmap.width || !bitmap.height) {
      bitmap.close?.();
      throw new Error("The selected file did not contain a readable image.");
    }
    releaseSelectedImage();
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    imageCanvas.width = Math.max(1, Math.round(bitmap.width * scale));
    imageCanvas.height = Math.max(1, Math.round(bitmap.height * scale));
    selectedImage = { bitmap, name: file.name };
    byId("image-empty").hidden = true;
    imageCanvas.hidden = false;
    byId("image-brightness").value = "100";
    byId("image-contrast").value = "100";
    enableImageControls(true);
    drawEditedImage();
    setStatus(byId("image-status"), `${bitmap.width} × ${bitmap.height} image ready · only in this tab.`, "success");
    updateMotionPreview();
  } catch (error) {
    setStatus(byId("image-status"), error.message || "The selected file could not be decoded as an image.", "error");
  }
});

byId("image-brightness").addEventListener("input", drawEditedImage);
byId("image-contrast").addEventListener("input", drawEditedImage);
byId("image-reset").addEventListener("click", () => {
  if (!selectedImage) return;
  byId("image-brightness").value = "100";
  byId("image-contrast").value = "100";
  drawEditedImage();
  setStatus(byId("image-status"), "Edits reset to the original local image.", "success");
});
byId("image-download").addEventListener("click", () => {
  if (!selectedImage) {
    setStatus(byId("image-status"), "Choose an image before downloading an edit.", "warning");
    return;
  }
  imageCanvas.toBlob((blob) => {
    if (!blob) {
      setStatus(byId("image-status"), "The browser could not export this canvas. Try a different image.", "error");
      return;
    }
    if (editedImageUrl) URL.revokeObjectURL(editedImageUrl);
    editedImageUrl = URL.createObjectURL(blob);
    const download = byId("image-download-link");
    download.href = editedImageUrl;
    download.download = "orion-edited-image.png";
    download.hidden = false;
    setStatus(byId("image-status"), "Edited PNG is ready. Choose Download edited PNG to save it.", "success");
  }, "image/png");
});

const motionCanvas = byId("motion-canvas");
const motionContext = motionCanvas.getContext("2d");
let motionRecorder = null;
let motionStream = null;
let motionCancelled = false;
let renderedVideoUrl = null;
let pendingTranscript = "";
let assistantPopup = null;

function drawMotion(seconds = 0) {
  if (!motionContext) return;
  const ctx = motionContext;
  const w = motionCanvas.width;
  const h = motionCanvas.height;
  const phase = ((seconds % 6) / 6) * Math.PI * 2;
  const background = ctx.createLinearGradient(0, 0, w, h);
  background.addColorStop(0, "#11152d");
  background.addColorStop(0.55, "#16152d");
  background.addColorStop(1, "#091421");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(151, 164, 211, .08)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= w; x += 48) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  const glow = ctx.createRadialGradient(w * (0.25 + 0.5 * (0.5 + Math.sin(phase) * 0.5)), h * 0.5, 12, w / 2, h / 2, w * 0.68);
  glow.addColorStop(0, "rgba(108, 182, 215, .28)");
  glow.addColorStop(0.52, "rgba(119, 89, 190, .12)");
  glow.addColorStop(1, "rgba(5, 8, 18, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgba(125, 232, 242, .7)";
  ctx.fillRect(54, 53, 38 + Math.sin(phase) * 14, 2);

  if (byId("motion-source").value === "image" && selectedImage) {
    const bitmap = selectedImage.bitmap;
    const maxW = w * 0.72;
    const maxH = h * 0.67;
    const scale = Math.min(maxW / bitmap.width, maxH / bitmap.height);
    const imageW = bitmap.width * scale;
    const imageH = bitmap.height * scale;
    const x = (w - imageW) / 2 + Math.sin(phase) * 21;
    const y = (h - imageH) / 2 + Math.cos(phase) * 9;
    ctx.save();
    ctx.shadowBlur = 26;
    ctx.shadowColor = "rgba(125, 232, 242, .45)";
    ctx.drawImage(bitmap, x, y, imageW, imageH);
    ctx.restore();
  } else {
    const text = byId("motion-text").value.trim() || "A thought in motion";
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "600 58px Segoe UI, sans-serif";
    ctx.fillStyle = "#f2efff";
    ctx.shadowColor = "rgba(174, 151, 255, .5)";
    ctx.shadowBlur = 20;
    ctx.fillText(text, w / 2 + Math.sin(phase) * 28, h / 2 + Math.cos(phase) * 11, w - 100);
    ctx.restore();
  }
  ctx.fillStyle = "rgba(197, 207, 231, .7)";
  ctx.font = "600 12px Segoe UI, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("ORION / LOCAL MOTION STUDY", 54, h - 42);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(125, 232, 242, .86)";
  ctx.fillText("NO CLOUD RENDER", w - 54, h - 42);
}

function updateMotionPreview() {
  drawMotion(performance.now() / 1000);
}

function animateMotionPreview(now) {
  if (!prefersReducedMotion && !motionRecorder) drawMotion(now / 1000);
  requestAnimationFrame(animateMotionPreview);
}

function supportedVideoMimeType() {
  return getVideoMimeType(window.MediaRecorder, motionCanvas);
}

function updateMotionSupport() {
  const supported = Boolean(supportedVideoMimeType());
  byId("motion-support").textContent = supported
    ? "MediaRecorder and canvas capture are available. Render exports a short WebM file."
    : "Video export is unavailable here: this browser needs MediaRecorder, canvas captureStream, and a supported WebM codec.";
  byId("motion-support").dataset.kind = supported ? "success" : "warning";
}

async function renderMotionVideo() {
  if (motionRecorder) return;
  const mimeType = supportedVideoMimeType();
  if (!mimeType) {
    setStatus(byId("motion-status"), "This browser cannot record canvas video. No export was created.", "warning");
    return;
  }
  if (byId("motion-source").value === "image" && !selectedImage) {
    setStatus(byId("motion-status"), "Choose a local image in Image edit first, or select Text motion.", "warning");
    return;
  }
  let stream;
  let recorder;
  try {
    stream = motionCanvas.captureStream(24);
    recorder = new MediaRecorder(stream, { mimeType });
  } catch {
    stream?.getTracks().forEach((track) => track.stop());
    setStatus(byId("motion-status"), "MediaRecorder could not initialize with the available codec. No video was created.", "error");
    return;
  }
  motionStream = stream;
  motionRecorder = recorder;
  motionCancelled = false;
  const chunks = [];
  byId("motion-render").disabled = true;
  byId("motion-cancel").hidden = false;
  byId("motion-download").hidden = true;
  setStatus(byId("motion-status"), "Recording six seconds of local canvas motion…");
  recorder.addEventListener("dataavailable", (event) => {
    if (event.data?.size) chunks.push(event.data);
  });
  recorder.addEventListener("error", () => {
    motionCancelled = true;
    setStatus(byId("motion-status"), "The browser stopped recording with an error. No video was exported.", "error");
    if (recorder.state !== "inactive") recorder.stop();
  }, { once: true });
  recorder.addEventListener("stop", () => {
    stream.getTracks().forEach((track) => track.stop());
    motionStream = null;
    motionRecorder = null;
    byId("motion-render").disabled = false;
    byId("motion-cancel").hidden = true;
    if (motionCancelled) {
      setStatus(byId("motion-status"), "Render stopped. No video download was created.", "warning");
      updateMotionPreview();
      return;
    }
    const blob = new Blob(chunks, { type: mimeType });
    if (!blob.size) {
      setStatus(byId("motion-status"), "The browser returned an empty recording. No download was created.", "error");
      updateMotionPreview();
      return;
    }
    if (renderedVideoUrl) URL.revokeObjectURL(renderedVideoUrl);
    renderedVideoUrl = URL.createObjectURL(blob);
    const download = byId("motion-download");
    download.href = renderedVideoUrl;
    download.download = "orion-local-motion.webm";
    download.hidden = false;
    setStatus(byId("motion-status"), `Render complete · ${(blob.size / 1024).toFixed(0)} KB WebM ready to download.`, "success");
    updateMotionPreview();
  }, { once: true });
  const startAt = performance.now();
  const renderFrame = (now) => {
    if (!motionRecorder || motionRecorder.state === "inactive") return;
    const elapsed = now - startAt;
    drawMotion(elapsed / 1000);
    if (elapsed < 6000) requestAnimationFrame(renderFrame);
    else if (recorder.state !== "inactive") recorder.stop();
  };
  try {
    recorder.start(250);
    requestAnimationFrame(renderFrame);
  } catch {
    motionCancelled = true;
    if (recorder.state !== "inactive") recorder.stop();
    setStatus(byId("motion-status"), "The browser could not begin canvas recording. No export was created.", "error");
  }
}

byId("motion-source").addEventListener("change", updateMotionPreview);
byId("motion-text").addEventListener("input", updateMotionPreview);
byId("motion-render").addEventListener("click", renderMotionVideo);
byId("motion-cancel").addEventListener("click", () => {
  if (!motionRecorder || motionRecorder.state === "inactive") return;
  motionCancelled = true;
  motionRecorder.stop();
});
updateMotionPreview();
requestAnimationFrame(animateMotionPreview);
updateMotionSupport();
enableImageControls(false);
window.addEventListener("pagehide", () => {
  if (motionRecorder && motionRecorder.state !== "inactive") {
    motionCancelled = true;
    motionRecorder.stop();
  }
  motionStream?.getTracks().forEach((track) => track.stop());
  releaseSelectedImage();
  if (editedImageUrl) URL.revokeObjectURL(editedImageUrl);
  if (renderedVideoUrl) URL.revokeObjectURL(renderedVideoUrl);
});

let recognition = null;
let recognizing = false;
const SpeechRecognition = getSpeechRecognitionConstructor(window);

function updateSpeechButton() {
  byId("speech-recognition-toggle").textContent = recognizing ? "Stop microphone" : "Start microphone";
  byId("speech-recognition-toggle").setAttribute("aria-pressed", String(recognizing));
}

if (!window.isSecureContext) {
  setStatus(byId("speech-status"), "Speech recognition needs a secure context. Open this app through localhost to try it.", "warning");
} else if (!SpeechRecognition) {
  setStatus(byId("speech-status"), "SpeechRecognition is unavailable in this browser. You can still type or paste text into the review field.", "warning");
} else {
  setStatus(byId("speech-status"), "Microphone is off. Start only when you are ready; review captured words before use.");
}

function stopRecognition() {
  if (!recognition || !recognizing) return;
  try { recognition.stop(); } catch {}
  recognizing = false;
  updateSpeechButton();
}
window.addEventListener("pagehide", stopRecognition);

byId("speech-recognition-toggle").addEventListener("click", () => {
  if (recognizing) {
    stopRecognition();
    setStatus(byId("speech-status"), "Recognition stopped. Review the text before use.");
    return;
  }
  if (!window.isSecureContext || !SpeechRecognition) {
    setStatus(byId("speech-status"), !window.isSecureContext
      ? "Microphone recognition requires a secure context such as localhost."
      : "This browser does not support SpeechRecognition. Nothing was recorded.", "warning");
    return;
  }
  try {
    recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => {
      recognizing = true;
      updateSpeechButton();
      setStatus(byId("speech-status"), "Microphone active · speak now. Audio is not submitted by ORION.", "warning");
    };
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (typeof transcript !== "string" || !transcript.trim()) {
        setStatus(byId("speech-status"), "No words were recognized. Try again or type into the review field.", "warning");
        return;
      }
      byId("transcript-review").value = transcript.trim().slice(0, 4000);
      setStatus(byId("speech-status"), "Words captured for review only. Nothing was sent or saved.", "success");
    };
    recognition.onerror = (event) => {
      const denied = event.error === "not-allowed" || event.error === "service-not-allowed";
      setStatus(byId("speech-status"), denied
        ? "Microphone permission was denied. Change browser permissions if you want to try again."
        : `Recognition stopped (${event.error || "browser error"}). The transcript was not sent.`, "warning");
    };
    recognition.onend = () => {
      recognizing = false;
      updateSpeechButton();
    };
    recognition.start();
    setStatus(byId("speech-status"), "Waiting for the browser to start microphone recognition…");
  } catch {
    recognizing = false;
    updateSpeechButton();
    setStatus(byId("speech-status"), "Recognition could not start. Check browser microphone support and permission.", "error");
  }
});

window.addEventListener("message", (event) => {
  if (event.origin !== window.location.origin || event.source !== assistantPopup) return;
  if (!event.data || event.data.type !== "orion-assistant-ready" || !pendingTranscript) return;
  event.source.postMessage({ type: "orion-reviewed-transcript", transcript: pendingTranscript }, window.location.origin);
  pendingTranscript = "";
  setStatus(byId("speech-status"), "Reviewed text opened in the assistant composer. Check it again before pressing Send.", "success");
  assistantPopup = null;
});

byId("transcript-use").addEventListener("click", () => {
  const transcript = byId("transcript-review").value.trim();
  if (!transcript) {
    setStatus(byId("speech-status"), "There is no reviewed text to open. Start recognition or type into the review field first.", "warning");
    byId("transcript-review").focus();
    return;
  }
  if (transcript.length > 4000) {
    setStatus(byId("speech-status"), "Keep reviewed text under 4,000 characters before using it in the assistant.", "warning");
    return;
  }
  const popup = window.open("/", "_blank");
  if (!popup) {
    setStatus(byId("speech-status"), "The browser blocked the assistant window. Allow popups for this local app, or select and copy the reviewed text manually.", "warning");
    return;
  }
  assistantPopup = popup;
  pendingTranscript = transcript;
  setStatus(byId("speech-status"), "Opening a new assistant tab with your reviewed text. It will not be sent automatically.");
  window.setTimeout(() => {
    if (assistantPopup === popup && pendingTranscript && popup.closed) {
      assistantPopup = null;
      pendingTranscript = "";
      setStatus(byId("speech-status"), "The assistant window closed before receiving the reviewed text. Nothing was sent.", "warning");
    }
  }, 1000);
});

updateSpeechButton();
byId("transcript-review").addEventListener("input", () => {
  setStatus(byId("speech-status"), byId("transcript-review").value.trim()
    ? "Text is available for review. It is not saved or sent unless you explicitly open the assistant."
    : "Microphone is off. Start only when you are ready; review captured words before use.");
});

const mapPort = window.location.port ? `:${window.location.port}` : "";
byId("maps-loopback-referrer").textContent = `http://127.0.0.1${mapPort}/*`;
byId("maps-localhost-referrer").textContent = `http://localhost${mapPort}/*`;

async function checkMapsConfiguration() {
  const button = byId("maps-submit");
  button.disabled = true;
  try {
    const response = await fetch("/api/maps/status", { cache: "no-store" });
    const status = await response.json();
    if (!response.ok) throw new Error(status.error || "The local server could not check Maps configuration.");
    if (!status.configured) {
      setStatus(byId("maps-status"), "Google Maps is not configured. Map search is disabled until GOOGLE_MAPS_BROWSER_API_KEY is set and ORION restarts.", "warning");
      return;
    }
    button.disabled = false;
    setStatus(byId("maps-status"), "Google Maps is configured. Search sends only the place or address you enter to Google.", "success");
  } catch (error) {
    setStatus(byId("maps-status"), error.message || "Google Maps configuration could not be checked.", "error");
  }
}

byId("maps-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = byId("maps-query").value.trim();
  if (!query || query.length > 200) {
    setStatus(byId("maps-status"), "Enter a place or address under 200 characters.", "warning");
    return;
  }
  const button = byId("maps-submit");
  button.disabled = true;
  setStatus(byId("maps-status"), "Checking local Maps configuration…");
  try {
    const response = await fetch("/api/maps/config", { cache: "no-store" });
    const config = await response.json();
    if (!response.ok) throw new Error(config.error || "The local server could not load Maps configuration.");
    if (!config.configured || typeof config.browserApiKey !== "string" || !config.browserApiKey) {
      setStatus(byId("maps-status"), "Google Maps is not configured. Set GOOGLE_MAPS_BROWSER_API_KEY on the server and restart ORION.", "warning");
      return;
    }

    const mapUrl = new URL("https://www.google.com/maps/embed/v1/place");
    mapUrl.searchParams.set("key", config.browserApiKey);
    mapUrl.searchParams.set("q", query);
    byId("maps-frame").src = mapUrl.href;
    byId("maps-frame-wrap").hidden = false;
    setStatus(byId("maps-status"), "Map requested from Google Maps. If the panel shows an API error, check the Maps Embed API and key referrer restrictions.", "success");
  } catch (error) {
    setStatus(byId("maps-status"), error.message || "Google Maps configuration could not be loaded.", "error");
  } finally {
    button.disabled = false;
  }
});

void checkMapsConfiguration();
