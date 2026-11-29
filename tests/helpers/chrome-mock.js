/**
 * Chrome API mock for testing
 */

const mockStorage = {
  enabled: true,
  lastSpeed: 1.0,
  keyBindings: [],
  rememberSpeed: false,

  audioBoolean: false,
  startHidden: false,
  controllerOpacity: 0.3,
  controllerButtonSize: 14,
  blacklist: 'www.instagram.com\nx.com',
  logLevel: 1,
};

// Track onChanged listeners so set() can fire them
const onChangedListeners = [];

// The setup file auto-initializes the extension for every test file: a
// storage read, then a write of the default key bindings. A file whose tests
// finish first is torn down before those delayed callbacks fire; they
// dereference `window`, which is gone, and vitest fails the run on the
// uncaught ReferenceError. `chrome` outlives the jsdom globals, so it alone
// is not a sufficient liveness check. Every delayed callback in this mock
// goes through `later`, so none can outlive its test file.
const environmentAlive = () => !!globalThis.chrome && typeof window !== 'undefined';
const later = (callback, delay = 10) =>
  setTimeout(() => {
    if (environmentAlive()) {
      callback();
    }
  }, delay);

export const chromeMock = {
  storage: {
    sync: {
      get: (keys, callback) => {
        // Simulate async behavior
        later(() => {
          const result =
            typeof keys === 'object' && keys !== null
              ? Object.keys(keys).reduce((acc, key) => {
                  acc[key] = mockStorage[key] !== undefined ? mockStorage[key] : keys[key];
                  return acc;
                }, {})
              : { ...mockStorage };
          callback(result);
        });
      },
      set: (items, callback) => {
        // Build changes object BEFORE mutating storage (mirrors real chrome behavior)
        const changes = {};
        for (const [key, newValue] of Object.entries(items)) {
          changes[key] = { oldValue: mockStorage[key], newValue };
        }

        Object.assign(mockStorage, items);

        // Fire onChanged listeners asynchronously (mirrors real chrome behavior)
        later(() => {
          for (const listener of onChangedListeners) {
            listener(changes, 'sync');
          }
        }, 5);

        later(() => callback && callback());
      },
      remove: (keys, callback) => {
        const keysArray = Array.isArray(keys) ? keys : [keys];
        keysArray.forEach((key) => delete mockStorage[key]);
        later(() => callback && callback());
      },
      clear: (callback) => {
        Object.keys(mockStorage).forEach((key) => delete mockStorage[key]);
        later(() => callback && callback());
      },
    },
    onChanged: {
      addListener: (callback) => {
        onChangedListeners.push(callback);
      },
      removeListener: (callback) => {
        const idx = onChangedListeners.indexOf(callback);
        if (idx !== -1) {
          onChangedListeners.splice(idx, 1);
        }
      },
    },
  },
  runtime: {
    getURL: (path) => `chrome-extension://test-extension/${path}`,
    id: 'test-extension-id',
    lastError: null,
    onMessage: {
      addListener: (_callback) => {
        // Mock message listener
      },
    },
  },
  tabs: {
    query: (queryInfo, callback) => {
      callback([
        {
          id: 1,
          active: true,
          url: 'https://www.youtube.com/watch?v=test',
        },
      ]);
    },
    sendMessage: (tabId, message, callback) => {
      later(() => callback && callback({}));
    },
  },
  action: {
    setIcon: (details, callback) => {
      later(() => callback && callback());
    },
  },
};

/**
 * Install Chrome API mock into global scope
 */
export function installChromeMock() {
  globalThis.chrome = chromeMock;
}

/**
 * Clean up Chrome API mock from global scope
 */
export function cleanupChromeMock() {
  delete globalThis.chrome;
}

/**
 * Reset mock storage to defaults
 */
export function resetMockStorage() {
  Object.keys(mockStorage).forEach((key) => delete mockStorage[key]);
  Object.assign(mockStorage, {
    enabled: true,
    lastSpeed: 1.0,
    keyBindings: [],
    rememberSpeed: false,

    audioBoolean: false,
    startHidden: false,
    controllerOpacity: 0.3,
    controllerButtonSize: 14,
    blacklist: 'www.instagram.com\nx.com',
    logLevel: 1,
  });
  // Clear all onChanged listeners between tests
  onChangedListeners.length = 0;
}

/**
 * Get a direct reference to mock storage for assertions
 * This lets tests inspect what was actually written without going through get()
 */
export function getMockStorage() {
  return mockStorage;
}

/**
 * Write directly to mock storage WITHOUT firing onChanged listeners.
 * Simulates an external context (e.g. another tab) writing to chrome.storage
 * and then manually fires onChanged to simulate Chrome's behavior.
 */
export function simulateExternalStorageWrite(items) {
  const changes = {};
  for (const [key, newValue] of Object.entries(items)) {
    changes[key] = { oldValue: mockStorage[key], newValue };
  }
  Object.assign(mockStorage, items);

  // Fire chrome.storage.onChanged listeners (for bridge-level tests)
  for (const listener of onChangedListeners) {
    listener(changes, 'sync');
  }

  // Also fire VSC_STORAGE_CHANGED CustomEvent (for MAIN world StorageManager)
  document.documentElement.dispatchEvent(
    new CustomEvent('VSC_STORAGE_CHANGED', { detail: changes })
  );
}
