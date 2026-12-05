import test from "node:test";
import assert from "node:assert/strict";
import { createSpeechOutput } from "../public/speech-output.js";

class FakeUtterance {
  constructor(text) {
    this.text = text;
  }
}

function fakeSynthesis() {
  return {
    utterances: [],
    cancellations: 0,
    speak(utterance) { this.utterances.push(utterance); },
    cancel() { this.cancellations += 1; }
  };
}

test("speech output is off by default and speaks only supplied assistant text after opt-in", () => {
  const synthesis = fakeSynthesis();
  const output = createSpeechOutput({ synthesis, Utterance: FakeUtterance });

  assert.equal(output.supported, true);
  assert.equal(output.speak("Private text"), false);
  assert.equal(synthesis.utterances.length, 0);
  assert.equal(output.setEnabled(true), true);
  assert.equal(output.speak("  Actual assistant reply  ", "es"), true);
  assert.equal(synthesis.utterances.length, 1);
  assert.equal(synthesis.utterances[0].text, "Actual assistant reply");
  assert.equal(synthesis.utterances[0].lang, "es-ES");
});

test("speaking state follows native events and stop cancels the current utterance", () => {
  const synthesis = fakeSynthesis();
  const states = [];
  const output = createSpeechOutput({
    synthesis,
    Utterance: FakeUtterance,
    onState: (state) => states.push(state)
  });
  output.setEnabled(true);
  output.speak("A real response", "ar");
  const utterance = synthesis.utterances[0];
  assert.equal(output.isActive(), true);
  assert.deepEqual(states, []);

  utterance.onstart();
  assert.deepEqual(states, ["speaking"]);
  assert.equal(output.cancel(), true);
  assert.equal(synthesis.cancellations, 1);
  assert.equal(output.isActive(), false);
  assert.deepEqual(states, ["speaking", "idle"]);
  utterance.onend();
  assert.deepEqual(states, ["speaking", "idle"]);
});

test("speech errors end the visual state and unsupported browsers remain silent", () => {
  const synthesis = fakeSynthesis();
  const states = [];
  const output = createSpeechOutput({
    synthesis,
    Utterance: FakeUtterance,
    onState: (state) => states.push(state)
  });
  output.setEnabled(true);
  output.speak("An actual response");
  synthesis.utterances[0].onstart();
  synthesis.utterances[0].onerror();
  assert.deepEqual(states, ["speaking", "idle"]);
  assert.equal(output.isActive(), false);

  const unsupported = createSpeechOutput({ synthesis: null, Utterance: null });
  assert.equal(unsupported.supported, false);
  assert.equal(unsupported.setEnabled(true), false);
  assert.equal(unsupported.speak("An actual response"), false);
});
