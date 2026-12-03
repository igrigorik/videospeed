import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/unit/**/*.test.js', 'tests/integration/**/*.test.js'],
    setupFiles: ['./tests/helpers/vitest-setup.js'],
    testTimeout: 10000,
    hookTimeout: 10000,
    // Fake timers leave requestIdleCallback alone, so it stays the setTimeout
    // stub from vitest-setup.js and an idle callback is an ordinary fake timer.
    // fake-timers' own idle callback runs whenever it is the only timer
    // pending, even when it is due after the end of the advance in progress.
    // The clock then overshoots, and if that callback queues another (the
    // media scan does) the advance tries to step back and throws "Negative
    // ticks are not supported". It struck `advanceTimersByTimeAsync(0)` at
    // random, depending on whether a scan happened to be queued.
    fakeTimers: { toNotFake: ['requestIdleCallback', 'cancelIdleCallback'] },
    pool: 'forks',
    maxWorkers: 1, // jsdom + shared window.VSC globals isn't thread-safe
    reporters: ['default'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      exclude: ['node_modules/', 'dist/', 'tests/', 'scripts/', '*.config.*'],
    },
  },
});
