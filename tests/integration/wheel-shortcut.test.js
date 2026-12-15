/**
 * Wheel shortcuts end to end: stored binding -> runtime projection ->
 * controller wheel listener -> runAction -> the media under the pointer.
 */

import { installChromeMock, cleanupChromeMock, resetMockStorage } from '../helpers/chrome-mock.js';
import { createMockVideo, createMockDOM } from '../helpers/test-utils.js';
import { projectPreferences } from '../../src/utils/runtime-settings.js';

let mockDOM;

describe('Wheel shortcut integration', () => {
  beforeEach(() => {
    installChromeMock();
    resetMockStorage();
    mockDOM = createMockDOM();
    window.VSC.stateManager?.controllers.clear();
    window.VSC.siteHandlerManager?.initialize(document);
  });

  afterEach(() => {
    cleanupChromeMock();
    window.VSC.stateManager?.controllers.clear();
    document.querySelectorAll('video, audio').forEach((el) => el.remove());
    mockDOM?.cleanup();
  });

  // What the options page stores for a recorded wheel direction.
  const storedWheelBinding = (action, code, value, modifiers) => ({
    action,
    code,
    key: null,
    keyCode: null,
    displayKey: code === 'WheelUp' ? 'Wheel Up' : 'Wheel Down',
    value,
    predefined: false,
    ...(modifiers ? { modifiers } : {}),
  });

  async function setup(extraBindings) {
    const config = window.VSC.videoSpeedConfig;
    await config.load();
    config.settings.keyBindings = projectPreferences({
      keyBindings: [...window.VSC.Constants.DEFAULT_SETTINGS.keyBindings, ...extraBindings],
    }).keyBindings;

    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);

    const make = () => {
      const video = createMockVideo();
      mockDOM.container.appendChild(video);
      const controller = new window.VSC.VideoController(video, null, config, actionHandler);
      const el = controller.div.shadowRoot.querySelector('#controller');
      const enter = new MouseEvent('mouseenter');
      Object.defineProperty(enter, 'timeStamp', { value: 0 });
      el.dispatchEvent(enter);
      return { video, el };
    };
    return { a: make(), b: make() };
  }

  function wheel(el, options) {
    const event = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      composed: true,
      deltaMode: WheelEvent.DOM_DELTA_PIXEL,
      ...options,
    });
    Object.defineProperty(event, 'timeStamp', { value: 1000 });
    el.dispatchEvent(event);
    return event;
  }

  it('a wheel binding survives the runtime projection', () => {
    const [binding] = projectPreferences({
      keyBindings: [
        storedWheelBinding('louder', 'WheelUp', 0.1, {
          ctrl: false,
          alt: true,
          shift: false,
          meta: false,
        }),
      ],
    }).keyBindings;

    expect(binding.code).toBe('WheelUp');
    expect(binding.action).toBe('louder');
    expect(binding.value).toBe(0.1);
    expect(binding.modifiers.alt).toBe(true);
  });

  it('changes the speed of the video under the pointer only', async () => {
    const { a, b } = await setup([
      storedWheelBinding('faster', 'WheelUp', 0.25),
      storedWheelBinding('slower', 'WheelDown', 0.25),
    ]);

    wheel(a.el, { deltaY: -100 });
    expect(a.video.playbackRate).toBeCloseTo(1.25);
    expect(b.video.playbackRate).toBeCloseTo(1.0);

    wheel(a.el, { deltaY: 100 });
    expect(a.video.playbackRate).toBeCloseTo(1.0);
  });

  it('can drive volume instead of speed', async () => {
    const { a } = await setup([
      storedWheelBinding('softer', 'WheelDown', 0.2),
      storedWheelBinding('louder', 'WheelUp', 0.2),
    ]);
    a.video.volume = 0.5;

    wheel(a.el, { deltaY: 100 });

    expect(a.video.volume).toBeCloseTo(0.3);
    expect(a.video.playbackRate).toBeCloseTo(1.0);
  });

  it('with no wheel binding the wheel changes nothing and is not consumed', async () => {
    const { a } = await setup([]);

    const event = wheel(a.el, { deltaY: -100 });

    expect(a.video.playbackRate).toBeCloseTo(1.0);
    expect(event.defaultPrevented).toBe(false);
  });
});
