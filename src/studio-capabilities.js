export function getVideoMimeType(MediaRecorderConstructor, canvas) {
  if (typeof MediaRecorderConstructor !== "function" || typeof canvas?.captureStream !== "function") return "";
  const candidates = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  return candidates.find((mime) => MediaRecorderConstructor.isTypeSupported?.(mime)) || "";
}

export function getSpeechRecognitionConstructor(browserWindow) {
  return browserWindow?.SpeechRecognition || browserWindow?.webkitSpeechRecognition || null;
}

export function supportsLocalImage(file) {
  return Boolean(file &&
    /^image\/(?:png|jpeg|webp|gif|bmp|avif)$/i.test(file.type) &&
    file.size <= 20 * 1024 * 1024);
}

export function getUpcomingBeats(nextAt, currentTime, interval = 0.3, lookAhead = 0.12) {
  if (![nextAt, currentTime, interval, lookAhead].every(Number.isFinite) || interval <= 0 || lookAhead < 0) {
    return { beats: [], nextAt };
  }
  const beats = [];
  while (nextAt < currentTime + lookAhead && beats.length < 8) {
    beats.push(nextAt);
    nextAt += interval;
  }
  return { beats, nextAt };
}
