import test from "node:test";
import assert from "node:assert/strict";
import { getSpeechRecognitionConstructor, getUpcomingBeats, getVideoMimeType, supportsLocalImage } from "../src/studio-capabilities.js";

test("video export requires canvas capture and chooses only a browser-supported local WebM codec", () => {
  class Recorder {}
  Recorder.isTypeSupported = (mime) => mime === "video/webm;codecs=vp8";
  assert.equal(getVideoMimeType(null, { captureStream() {} }), "");
  assert.equal(getVideoMimeType(Recorder, {}), "");
  assert.equal(getVideoMimeType(Recorder, { captureStream() {} }), "video/webm;codecs=vp8");
  class UnsupportedRecorder {}
  UnsupportedRecorder.isTypeSupported = () => false;
  assert.equal(getVideoMimeType(UnsupportedRecorder, { captureStream() {} }), "");
});

test("speech recognition detection honors standard and vendor-prefixed browser APIs", () => {
  class StandardRecognition {}
  class VendorRecognition {}
  assert.equal(getSpeechRecognitionConstructor({ SpeechRecognition: StandardRecognition }), StandardRecognition);
  assert.equal(getSpeechRecognitionConstructor({ webkitSpeechRecognition: VendorRecognition }), VendorRecognition);
  assert.equal(getSpeechRecognitionConstructor({}), null);
});

test("music scheduler advances through a bounded lookahead without chasing future beats", () => {
  assert.deepEqual(getUpcomingBeats(2.05, 2), { beats: [2.05], nextAt: 2.3499999999999996 });
  assert.deepEqual(getUpcomingBeats(2.2, 2), { beats: [], nextAt: 2.2 });
  const overdue = getUpcomingBeats(-10, 2);
  assert.equal(overdue.beats.length, 8);
  assert.ok(overdue.nextAt > -10);
  assert.deepEqual(getUpcomingBeats(1, 1, 0), { beats: [], nextAt: 1 });
});

test("local image processing allows bounded raster formats and rejects vector or oversized files", () => {
  assert.equal(supportsLocalImage({ type: "image/png", size: 1024 }), true);
  assert.equal(supportsLocalImage({ type: "image/webp", size: 20 * 1024 * 1024 }), true);
  assert.equal(supportsLocalImage({ type: "image/svg+xml", size: 1024 }), false);
  assert.equal(supportsLocalImage({ type: "image/png", size: 20 * 1024 * 1024 + 1 }), false);
  assert.equal(supportsLocalImage(null), false);
});
