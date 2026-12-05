export function isValidTimestamp(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

export function createLocalStore(storageProvider, key, validate) {
  let protectedInvalidData = false;
  const getStorage = () => typeof storageProvider === "function" ? storageProvider() : storageProvider;

  return {
    load(defaultValue) {
      let serialized;
      try {
        serialized = getStorage().getItem(key);
      } catch {
        return { data: structuredClone(defaultValue), status: "unavailable" };
      }
      if (serialized === null) return { data: structuredClone(defaultValue), status: "empty" };

      let parsed;
      try {
        parsed = JSON.parse(serialized);
      } catch {
        protectedInvalidData = true;
        return { data: structuredClone(defaultValue), status: "invalid" };
      }
      try {
        if (!validate(parsed)) {
          protectedInvalidData = true;
          return { data: structuredClone(defaultValue), status: "invalid" };
        }
      } catch {
        protectedInvalidData = true;
        return { data: structuredClone(defaultValue), status: "invalid" };
      }
      return { data: parsed, status: "loaded" };
    },

    save(value) {
      if (protectedInvalidData) return { saved: false, reason: "invalid" };
      try {
        getStorage().setItem(key, JSON.stringify(value));
        return { saved: true, reason: null };
      } catch {
        return { saved: false, reason: "unavailable" };
      }
    },

    clear() {
      try {
        getStorage().removeItem(key);
        protectedInvalidData = false;
        return true;
      } catch {
        return false;
      }
    },

    isProtected() {
      return protectedInvalidData;
    }
  };
}
