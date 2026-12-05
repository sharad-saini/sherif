import test from "node:test";
import assert from "node:assert/strict";
import { createLocalStore, isValidTimestamp } from "../public/local-store.js";

const defaults = { settings: { name: "ORION", language: "en" }, items: [] };
const validate = (value) =>
  value && typeof value === "object" &&
  value.settings?.name === "ORION" &&
  value.settings?.language === "en" &&
  Array.isArray(value.items);

function memoryStorage(initialValue = null) {
  const values = new Map(initialValue === null ? [] : [["orion.local.v1", initialValue]]);
  return {
    values,
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
    removeItem(key) { values.delete(key); }
  };
}

test("stored timestamps must be valid dates", () => {
  assert.equal(isValidTimestamp("2026-11-17T12:00:00.000Z"), true);
  assert.equal(isValidTimestamp("not-a-date"), false);
  assert.equal(isValidTimestamp(""), false);
  assert.equal(isValidTimestamp(123), false);
});

test("malformed persisted data is protected from writes until explicit clear", () => {
  const original = "{not valid json";
  const storage = memoryStorage(original);
  const store = createLocalStore(storage, "orion.local.v1", validate);

  assert.deepEqual(store.load(defaults), { data: defaults, status: "invalid" });
  assert.equal(store.isProtected(), true);
  assert.deepEqual(store.save({ settings: { name: "Changed" }, items: [] }), {
    saved: false,
    reason: "invalid"
  });
  assert.equal(storage.getItem("orion.local.v1"), original);

  assert.equal(store.clear(), true);
  assert.equal(store.isProtected(), false);
  assert.deepEqual(store.save(defaults), { saved: true, reason: null });
  assert.deepEqual(JSON.parse(storage.getItem("orion.local.v1")), defaults);
});

test("schema-invalid data is protected and inaccessible storage stays on unavailable path", () => {
  const storage = memoryStorage(JSON.stringify({ settings: { name: "Broken" }, items: [] }));
  const store = createLocalStore(storage, "orion.local.v1", validate);
  assert.equal(store.load(defaults).status, "invalid");
  assert.equal(store.save(defaults).reason, "invalid");

  const unavailable = createLocalStore({
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
    removeItem() { throw new Error("blocked"); }
  }, "orion.local.v1", validate);
  assert.equal(unavailable.load(defaults).status, "unavailable");
  assert.equal(unavailable.isProtected(), false);
  assert.deepEqual(unavailable.save(defaults), { saved: false, reason: "unavailable" });
  assert.equal(unavailable.clear(), false);
});
