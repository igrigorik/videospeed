/**
 * Tests for event.code-based keyboard matching algorithm in EventManager.
 * Covers: chord match, simple match, legacy fallback, IME guard, dedup, precedence.
 */

import {
  installChromeMock,
  cleanupChromeMock,
  resetMockStorage,
} from '../../helpers/chrome-mock.js';
import { createMockVideo, createMockDOM } from '../../helpers/test-utils.js';
let mockDOM;

function setupEnv(keyBindings) {
  const config = window.VSC.videoSpeedConfig;
  config._loaded = true;
  config.settings.keyBindings = keyBindings;

  const actions = [];
  const actionHandler = {
    runAction: (action, value, _event) => actions.push({ action, value }),
  };

  const eventManager = new window.VSC.EventManager(config, actionHandler);

  const video = createMockVideo({ playbackRate: 1.0 });
  if (!video.parentElement) {
    mockDOM.container.appendChild(video);
  }
  video.vsc = { div: document.createElement('div'), speedIndicator: { textContent: '1.00' } };
  window.VSC.stateManager.controllers.set('test-video', {
    id: 'test-video',
    element: video,
    videoSrc: 'test',
    tagName: 'VIDEO',
    created: Date.now(),
    isActive: true,
  });

  return { config, eventManager, actions, video };
}

function makeEvent(overrides = {}) {
  return {
    code: overrides.code || '',
    key: overrides.key || '',
    keyCode: overrides.keyCode || 0,
    ctrlKey: overrides.ctrlKey || false,
    altKey: overrides.altKey || false,
    shiftKey: overrides.shiftKey || false,
    metaKey: overrides.metaKey || false,
    isComposing: overrides.isComposing || false,
    timeStamp: overrides.timeStamp || Date.now(),
    type: overrides.type || 'keydown',
    target: overrides.target || document.body,
    preventDefault: () => {},
    stopPropagation: () => {},
  };
}

describe('EventManager Matching', () => {
  beforeEach(() => {
    installChromeMock();
    resetMockStorage();
    mockDOM = createMockDOM();
    if (window.VSC && window.VSC.stateManager) {
      window.VSC.stateManager.controllers.clear();
    }
  });

  afterEach(() => {
    cleanupChromeMock();
    if (mockDOM) {
      mockDOM.cleanup();
    }
  });

  // Typing context: a key typed into a text field is never a shortcut.

  describe('while typing', () => {
    const FASTER = [
      { action: 'faster', code: 'KeyD', key: 68, keyCode: 68, value: 0.1, force: false },
    ];

    /** Press D in `field`, heard the way the extension hears it: on the document. */
    function typeInto(eventManager, field) {
      const listener = (event) => eventManager.handleKeydown(event);
      document.addEventListener('keydown', listener, true);
      try {
        field.dispatchEvent(
          new KeyboardEvent('keydown', { code: 'KeyD', key: 'd', bubbles: true, composed: true })
        );
      } finally {
        document.removeEventListener('keydown', listener, true);
      }
    }

    function shadowHost() {
      const host = document.createElement('div');
      host.attachShadow({ mode: 'open' });
      mockDOM.container.appendChild(host);
      return host;
    }

    it.each([
      ['an input', () => document.createElement('input')],
      ['a textarea', () => document.createElement('textarea')],
      [
        'editable content',
        () => {
          const editable = document.createElement('div');
          // jsdom does not derive isContentEditable from the attribute.
          Object.defineProperty(editable, 'isContentEditable', { value: true });
          return editable;
        },
      ],
    ])('ignores a key typed into %s inside a shadow root', (_label, createField) => {
      const { eventManager, actions } = setupEnv(FASTER);
      const host = shadowHost();
      const field = host.shadowRoot.appendChild(createField());

      typeInto(eventManager, field);

      expect(actions).toEqual([]);
    });

    it('ignores a key typed into a field two shadow roots deep', () => {
      const { eventManager, actions } = setupEnv(FASTER);
      const inner = shadowHost().shadowRoot.appendChild(document.createElement('div'));
      const field = inner
        .attachShadow({ mode: 'open' })
        .appendChild(document.createElement('textarea'));

      typeInto(eventManager, field);

      expect(actions).toEqual([]);
    });

    it('still ignores a key typed into an ordinary field', () => {
      const { eventManager, actions } = setupEnv(FASTER);
      const field = mockDOM.container.appendChild(document.createElement('input'));

      typeInto(eventManager, field);

      expect(actions).toEqual([]);
    });

    it('runs the shortcut for a key pressed on a non-field inside a shadow root', () => {
      const { eventManager, actions } = setupEnv(FASTER);
      const button = shadowHost().shadowRoot.appendChild(document.createElement('button'));

      typeInto(eventManager, button);

      expect(actions).toEqual([{ action: 'faster', value: 0.1 }]);
    });

    it('runs the shortcut on a slider, but leaves it the keys that move it', () => {
      const { eventManager, actions } = setupEnv([
        ...FASTER,
        { action: 'advance', code: 'ArrowRight', keyCode: 39, value: 10 },
      ]);
      const slider = mockDOM.container.appendChild(document.createElement('input'));
      slider.type = 'range';

      eventManager.handleKeydown(makeEvent({ code: 'KeyD', key: 'd', target: slider }));
      eventManager.handleKeydown(
        makeEvent({ code: 'ArrowRight', key: 'ArrowRight', target: slider })
      );

      expect(actions).toEqual([{ action: 'faster', value: 0.1 }]);
    });

    it('cannot see into a closed shadow root: the host is all the page reveals', () => {
      const { eventManager, actions } = setupEnv(FASTER);
      const host = document.createElement('div');
      const field = host
        .attachShadow({ mode: 'closed' })
        .appendChild(document.createElement('input'));
      mockDOM.container.appendChild(host);

      typeInto(eventManager, field);

      // Known limit. If this starts passing as [], the comment on keyOrigin is stale.
      expect(actions).toEqual([{ action: 'faster', value: 0.1 }]);
    });

    it('falls back to the event target when the event has no composed path', () => {
      const { eventManager, actions } = setupEnv(FASTER);

      eventManager.handleKeydown(
        makeEvent({ code: 'KeyD', key: 'd', target: document.createElement('input') })
      );

      expect(actions).toEqual([]);
    });
  });

  // Chord matching

  it('Chord: Ctrl+KeyS matches chord binding, not simple binding', () => {
    const { eventManager, actions } = setupEnv([
      { action: 'slower', code: 'KeyS', key: 83, keyCode: 83, value: 0.1, force: false },
      {
        action: 'save-chord',
        code: 'KeyS',
        key: 83,
        keyCode: 83,
        value: 0,
        force: false,
        modifiers: { ctrl: true, alt: false, shift: false, meta: false },
      },
    ]);

    eventManager.handleKeydown(
      makeEvent({
        code: 'KeyS',
        key: 's',
        keyCode: 83,
        ctrlKey: true,
        timeStamp: 100,
      })
    );

    expect(actions.length).toBe(1);
    expect(actions[0].action).toBe('save-chord');
  });

  // Simple matching

  it('Simple: KeyS matches simple binding when no modifiers active', () => {
    const { eventManager, actions } = setupEnv([
      {
        action: 'slower',
        code: 'KeyS',
        key: 83,
        keyCode: 83,
        displayKey: 's',
        value: 0.1,
        force: false,
      },
    ]);

    eventManager.handleKeydown(
      makeEvent({
        code: 'KeyS',
        key: 's',
        keyCode: 83,
        timeStamp: 200,
      })
    );

    expect(actions.length).toBe(1);
    expect(actions[0].action).toBe('slower');
  });

  it('Simple: Shift+KeyS still matches simple KeyS binding (backward compat)', () => {
    const { eventManager, actions } = setupEnv([
      {
        action: 'slower',
        code: 'KeyS',
        key: 83,
        keyCode: 83,
        displayKey: 's',
        value: 0.1,
        force: false,
      },
    ]);

    eventManager.handleKeydown(
      makeEvent({
        code: 'KeyS',
        key: 'S',
        keyCode: 83,
        shiftKey: true,
        timeStamp: 300,
      })
    );

    expect(actions.length).toBe(1);
    expect(actions[0].action).toBe('slower');
  });

  it('Simple: Ctrl+KeyS does NOT match simple binding', () => {
    const { eventManager, actions } = setupEnv([
      {
        action: 'slower',
        code: 'KeyS',
        key: 83,
        keyCode: 83,
        displayKey: 's',
        value: 0.1,
        force: false,
      },
    ]);

    eventManager.handleKeydown(
      makeEvent({
        code: 'KeyS',
        key: 's',
        keyCode: 83,
        ctrlKey: true,
        timeStamp: 400,
      })
    );

    expect(actions.length).toBe(0);
  });

  // Legacy fallback

  it('Legacy: binding with code:null matches on keyCode', () => {
    const { eventManager, actions } = setupEnv([
      {
        action: 'custom',
        code: null,
        key: 255,
        keyCode: 255,
        displayKey: '',
        value: 0.1,
        force: false,
      },
    ]);

    eventManager.handleKeydown(
      makeEvent({
        code: 'Unidentified',
        key: '',
        keyCode: 255,
        timeStamp: 500,
      })
    );

    expect(actions.length).toBe(1);
    expect(actions[0].action).toBe('custom');
  });

  it('Legacy: Ctrl+keyCode does NOT match legacy binding (modifier gating)', () => {
    const { eventManager, actions } = setupEnv([
      { action: 'slower', code: null, key: 83, keyCode: 83, value: 0.1, force: false },
    ]);

    eventManager.handleKeydown(
      makeEvent({
        code: '',
        key: 's',
        keyCode: 83,
        ctrlKey: true,
        timeStamp: 600,
      })
    );

    expect(actions.length).toBe(0);
  });

  // Empty event.code runtime fallback

  it('Empty event.code: falls back to keyCode matching for all bindings', () => {
    const { eventManager, actions } = setupEnv([
      {
        action: 'slower',
        code: 'KeyS',
        key: 83,
        keyCode: 83,
        displayKey: 's',
        value: 0.1,
        force: false,
      },
    ]);

    eventManager.handleKeydown(
      makeEvent({
        code: '',
        key: 's',
        keyCode: 83,
        timeStamp: 700,
      })
    );

    expect(actions.length).toBe(1);
    expect(actions[0].action).toBe('slower');
  });

  // IME guards

  it('IME: isComposing=true should block all matching', () => {
    const { eventManager, actions } = setupEnv([
      { action: 'slower', code: 'KeyS', key: 83, keyCode: 83, value: 0.1, force: false },
    ]);

    eventManager.handleKeydown(
      makeEvent({
        code: 'KeyS',
        key: 's',
        keyCode: 83,
        isComposing: true,
        timeStamp: 800,
      })
    );

    expect(actions.length).toBe(0);
  });

  it('IME: keyCode 229 should block all matching', () => {
    const { eventManager, actions } = setupEnv([
      { action: 'slower', code: 'KeyS', key: 83, keyCode: 83, value: 0.1, force: false },
    ]);

    eventManager.handleKeydown(
      makeEvent({
        code: '',
        key: '',
        keyCode: 229,
        timeStamp: 900,
      })
    );

    expect(actions.length).toBe(0);
  });

  it('IME: key="Process" should block all matching', () => {
    const { eventManager, actions } = setupEnv([
      { action: 'slower', code: 'KeyS', key: 83, keyCode: 83, value: 0.1, force: false },
    ]);

    eventManager.handleKeydown(
      makeEvent({
        code: '',
        key: 'Process',
        keyCode: 0,
        timeStamp: 1000,
      })
    );

    expect(actions.length).toBe(0);
  });

  // Event deduplication

  it('Event dedup: same code+key+timeStamp+type should be deduplicated', () => {
    const { eventManager, actions } = setupEnv([
      {
        action: 'slower',
        code: 'KeyS',
        key: 83,
        keyCode: 83,
        displayKey: 's',
        value: 0.1,
        force: false,
      },
    ]);

    const event = makeEvent({ code: 'KeyS', key: 's', keyCode: 83, timeStamp: 1100 });
    eventManager.handleKeydown(event);
    eventManager.handleKeydown(event);

    expect(actions.length).toBe(1);
  });

  // Non-QWERTY layout matching
  // event.code is physical key position — the same physical key fires the same
  // binding regardless of what character it produces on the user's layout.
  // AZERTY 'Z' key is at physical position KeyW; a binding stored as code:"KeyW"
  // correctly fires when that key is pressed (event.code="KeyW").

  it('AZERTY: binding stored at correct physical code fires on that physical key', () => {
    // After re-recording on AZERTY, 'Z' key stores code:"KeyW" (physical position).
    // Pressing 'Z' on AZERTY produces event.code="KeyW" → match.
    const { eventManager, actions } = setupEnv([
      {
        action: 'rewind',
        code: 'KeyW',
        key: 87,
        keyCode: 87,
        displayKey: 'z',
        value: 10,
        force: false,
      },
    ]);
    eventManager.handleKeydown(makeEvent({ code: 'KeyW', key: 'z', keyCode: 90, timeStamp: 1150 }));
    expect(actions.length).toBe(1);
    expect(actions[0].action).toBe('rewind');
  });

  it('AZERTY: migrated binding (wrong code:"KeyZ") does NOT fire on AZERTY Z press (code:"KeyW")', () => {
    // The v2 migration stored code:"KeyZ" for keyCode:90 (QWERTY assumption).
    // On AZERTY, pressing 'Z' gives event.code="KeyW" — no match until user re-records.
    // This test documents the known migration artifact that prompts re-recording.
    const { eventManager, actions } = setupEnv([
      {
        action: 'rewind',
        code: 'KeyZ',
        key: 90,
        keyCode: 90,
        displayKey: 'z',
        value: 10,
        force: false,
      },
    ]);
    eventManager.handleKeydown(makeEvent({ code: 'KeyW', key: 'z', keyCode: 90, timeStamp: 1160 }));
    expect(actions.length).toBe(0);
  });

  // Dead key guard

  it('Dead key press does not trigger any binding', () => {
    // On French/European keyboards, keys like ^ are dead keys — the first
    // keypress produces event.key='Dead' and should not fire shortcuts.
    const { eventManager, actions } = setupEnv([
      {
        action: 'reset',
        code: 'BracketLeft',
        key: 192,
        keyCode: 192,
        displayKey: '`',
        value: 1.0,
        force: false,
      },
    ]);
    eventManager.handleKeydown(
      makeEvent({ code: 'BracketLeft', key: 'Dead', keyCode: 192, timeStamp: 1200 })
    );
    expect(actions.length).toBe(0);
  });

  // Numpad key matching

  it('Numpad: NumpadEnter binding fires correctly on NumpadEnter press', () => {
    const { eventManager, actions } = setupEnv([
      {
        action: 'reset',
        code: 'NumpadEnter',
        key: 13,
        keyCode: 13,
        displayKey: 'Num Enter',
        value: 1.0,
        force: false,
      },
    ]);
    eventManager.handleKeydown(
      makeEvent({ code: 'NumpadEnter', key: 'Enter', keyCode: 13, timeStamp: 1400 })
    );
    expect(actions.length).toBe(1);
    expect(actions[0].action).toBe('reset');
  });

  it('Numpad: Enter binding (code:"Enter") does NOT fire on NumpadEnter — keys are distinct, no coalesce', () => {
    const { eventManager, actions } = setupEnv([
      {
        action: 'reset',
        code: 'Enter',
        key: 13,
        keyCode: 13,
        displayKey: 'Enter',
        value: 1.0,
        force: false,
      },
    ]);
    eventManager.handleKeydown(
      makeEvent({ code: 'NumpadEnter', key: 'Enter', keyCode: 13, timeStamp: 1500 })
    );
    expect(actions.length).toBe(0);
  });

  it('displayKeyFromCode: NumpadEnter → "Num Enter" (distinct from regular Enter)', () => {
    expect(window.VSC.Constants.displayKeyFromCode('NumpadEnter')).toBe('Num Enter');
    expect(window.VSC.Constants.displayKeyFromCode('Enter')).toBe('Enter');
  });

  // Chord precedence

  it('Chord precedence: Ctrl+S chord fires instead of plain S binding', () => {
    const { eventManager, actions } = setupEnv([
      {
        action: 'slower',
        code: 'KeyS',
        key: 83,
        keyCode: 83,
        displayKey: 's',
        value: 0.1,
        force: false,
      },
      {
        action: 'ctrl-s-action',
        code: 'KeyS',
        key: 83,
        keyCode: 83,
        value: 0,
        force: true,
        modifiers: { ctrl: true, alt: false, shift: false, meta: false },
      },
    ]);

    // Plain S → slower
    eventManager.handleKeydown(
      makeEvent({
        code: 'KeyS',
        key: 's',
        keyCode: 83,
        timeStamp: 1200,
      })
    );
    expect(actions.length).toBe(1);
    expect(actions[0].action).toBe('slower');

    // Ctrl+S → chord action
    eventManager.handleKeydown(
      makeEvent({
        code: 'KeyS',
        key: 's',
        keyCode: 83,
        ctrlKey: true,
        timeStamp: 1300,
      })
    );
    expect(actions.length).toBe(2);
    expect(actions[1].action).toBe('ctrl-s-action');
  });
});
