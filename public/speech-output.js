const LANGUAGE_TAGS = {
  en: "en-US",
  es: "es-ES",
  ar: "ar-SA"
};

export function createSpeechOutput({ synthesis, Utterance, onState = () => {} } = {}) {
  const supported = Boolean(synthesis && typeof synthesis.speak === "function" &&
    typeof synthesis.cancel === "function" && typeof Utterance === "function");
  let enabled = false;
  let currentUtterance = null;

  function cancel() {
    if (!currentUtterance) return false;
    const utterance = currentUtterance;
    try {
      synthesis.cancel();
    } catch {
      return false;
    }
    if (currentUtterance === utterance) {
      currentUtterance = null;
      onState("idle");
    }
    return true;
  }

  function setEnabled(value) {
    enabled = Boolean(value) && supported;
    if (!enabled) cancel();
    return enabled;
  }

  function speak(text, language) {
    if (!enabled || !supported || typeof text !== "string" || !text.trim()) return false;
    cancel();
    let utterance;
    try {
      utterance = new Utterance(text.trim());
      utterance.lang = LANGUAGE_TAGS[language] || LANGUAGE_TAGS.en;
    } catch {
      onState("idle");
      return false;
    }
    const finish = () => {
      if (currentUtterance !== utterance) return;
      currentUtterance = null;
      onState("idle");
    };
    utterance.onstart = () => {
      if (currentUtterance === utterance) onState("speaking");
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    currentUtterance = utterance;
    try {
      synthesis.speak(utterance);
      return true;
    } catch {
      finish();
      return false;
    }
  }

  return {
    supported,
    setEnabled,
    speak,
    cancel,
    isActive: () => currentUtterance !== null
  };
}
