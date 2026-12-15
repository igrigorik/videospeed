/**
 * Mouse wheel over the controller is a shortcut input: it does nothing unless
 * the user bound WheelUp / WheelDown, and a bound notch is dispatched through
 * runAction like any other shortcut.
 */
describe('ControlsManager wheel shortcuts', () => {
  function setupWheelHandler(keyBindings) {
    const actionHandler = { runAction: vi.fn(), adjustSpeed: vi.fn() };
    const config = { settings: { keyBindings } };
    const controls = new window.VSC.ControlsManager(actionHandler, config);
    const shadow = document.createElement('div');
    const controller = document.createElement('div');

    controller.id = 'controller';
    shadow.appendChild(controller);
    controls.setupWheelHandler(shadow);

    const mouseenter = new MouseEvent('mouseenter');
    Object.defineProperty(mouseenter, 'timeStamp', { value: 100 });
    controller.dispatchEvent(mouseenter);

    return { actionHandler, controller };
  }

  function dispatchWheel(controller, options = {}, timeStamp = 500) {
    const event = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      deltaMode: WheelEvent.DOM_DELTA_PIXEL,
      deltaY: -100,
      ...options,
    });
    Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    controller.dispatchEvent(event);
    return event;
  }

  const SPEED_ON_WHEEL = [
    { action: 'faster', code: 'KeyD', keyCode: 68, value: 0.1 },
    { action: 'faster', code: 'WheelUp', value: 0.25 },
    { action: 'slower', code: 'WheelDown', value: 0.25 },
  ];

  it('does nothing with the default bindings: the wheel is not bound', () => {
    const defaults = window.VSC.Constants.DEFAULT_SETTINGS.keyBindings;
    expect(defaults.some((b) => /^Wheel/.test(b.code))).toBe(false);

    const { actionHandler, controller } = setupWheelHandler(defaults);
    const up = dispatchWheel(controller, { deltaY: -100 });
    const down = dispatchWheel(controller, { deltaY: 100 });

    expect(actionHandler.runAction).not.toHaveBeenCalled();
    expect(actionHandler.adjustSpeed).not.toHaveBeenCalled();
    // The page keeps its scroll.
    expect(up.defaultPrevented).toBe(false);
    expect(down.defaultPrevented).toBe(false);
  });

  it('runs the bound action with the binding value, per direction', () => {
    const { actionHandler, controller } = setupWheelHandler(SPEED_ON_WHEEL);

    const up = dispatchWheel(controller, { deltaY: -100 });
    expect(actionHandler.runAction).toHaveBeenLastCalledWith('faster', 0.25, up);
    expect(up.defaultPrevented).toBe(true);

    const down = dispatchWheel(controller, { deltaY: 100 });
    expect(actionHandler.runAction).toHaveBeenLastCalledWith('slower', 0.25, down);
    expect(down.defaultPrevented).toBe(true);
  });

  it('runs any action, not only speed', () => {
    const { actionHandler, controller } = setupWheelHandler([
      { action: 'louder', code: 'WheelUp', value: 0.1 },
    ]);

    const event = dispatchWheel(controller, { deltaY: -100 });

    expect(actionHandler.runAction).toHaveBeenCalledWith('louder', 0.1, event);
  });

  it('leaves the unbound direction to the page', () => {
    const { actionHandler, controller } = setupWheelHandler([
      { action: 'louder', code: 'WheelUp', value: 0.1 },
    ]);

    const down = dispatchWheel(controller, { deltaY: 100 });

    expect(actionHandler.runAction).not.toHaveBeenCalled();
    expect(down.defaultPrevented).toBe(false);
  });

  it('never treats browser zoom (Ctrl+wheel, pinch) as a shortcut', () => {
    const { actionHandler, controller } = setupWheelHandler(SPEED_ON_WHEEL);

    const event = dispatchWheel(controller, { ctrlKey: true });

    expect(actionHandler.runAction).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('ignores a notch before the pointer has rested on the controller', () => {
    const { actionHandler, controller } = setupWheelHandler(SPEED_ON_WHEEL);

    // mouseenter at 100, wheel at 200: under the 300ms dwell.
    const event = dispatchWheel(controller, {}, 200);

    expect(actionHandler.runAction).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('ignores touchpad scrolling', () => {
    const { actionHandler, controller } = setupWheelHandler(SPEED_ON_WHEEL);

    const event = dispatchWheel(controller, { deltaY: -8 });

    expect(actionHandler.runAction).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('accepts line-mode wheel notches (Firefox)', () => {
    const { actionHandler, controller } = setupWheelHandler(SPEED_ON_WHEEL);

    dispatchWheel(controller, { deltaMode: WheelEvent.DOM_DELTA_LINE, deltaY: -3 });

    expect(actionHandler.runAction).toHaveBeenCalledTimes(1);
  });

  it('matches modifiers exactly, so plain and chorded wheel can differ', () => {
    const { actionHandler, controller } = setupWheelHandler([
      { action: 'faster', code: 'WheelUp', value: 0.1 },
      {
        action: 'louder',
        code: 'WheelUp',
        value: 0.2,
        modifiers: { ctrl: false, alt: true, shift: false, meta: false },
      },
    ]);

    const plain = dispatchWheel(controller, { deltaY: -100 });
    expect(actionHandler.runAction).toHaveBeenLastCalledWith('faster', 0.1, plain);

    const alt = dispatchWheel(controller, { deltaY: -100, altKey: true });
    expect(actionHandler.runAction).toHaveBeenLastCalledWith('louder', 0.2, alt);

    actionHandler.runAction.mockClear();
    const meta = dispatchWheel(controller, { deltaY: -100, metaKey: true });
    expect(actionHandler.runAction).not.toHaveBeenCalled();
    expect(meta.defaultPrevented).toBe(false);
  });

  it('reads the horizontal axis for a Shift chord (Shift+wheel scrolls sideways)', () => {
    const { actionHandler, controller } = setupWheelHandler([
      {
        action: 'advance',
        code: 'WheelDown',
        value: 5,
        modifiers: { ctrl: false, alt: false, shift: true, meta: false },
      },
    ]);

    const event = dispatchWheel(controller, { deltaY: 0, deltaX: 100, shiftKey: true });

    expect(actionHandler.runAction).toHaveBeenCalledWith('advance', 5, event);
  });
});

describe('wheel shortcut codes', () => {
  it('keyboard matching can never select a wheel binding', () => {
    const config = {
      settings: {
        keyBindings: [{ action: 'faster', code: 'WheelUp', key: null, keyCode: null, value: 0.1 }],
      },
    };
    const manager = Object.create(window.VSC.EventManager.prototype);
    manager.config = config;

    // A key with no usable code falls back to keyCode matching; a wheel
    // binding has no keyCode and must not be picked up there either.
    const unidentified = { code: 'Unidentified', keyCode: 0 };
    const undefinedKeyCode = { code: '', keyCode: undefined };
    const ordinary = { code: 'KeyD', keyCode: 68 };

    expect(manager.findMatchingBinding(unidentified)).toBeUndefined();
    expect(manager.findMatchingBinding(undefinedKeyCode)).toBeUndefined();
    expect(manager.findMatchingBinding(ordinary)).toBeUndefined();
  });

  it('labels wheel codes for the options page', () => {
    const { displayKeyFromCode } = window.VSC.Constants;
    expect(displayKeyFromCode('WheelUp')).toBe('Wheel Up');
    expect(displayKeyFromCode('WheelDown')).toBe('Wheel Down');
  });

  it('derives the stored input and the touchpad verdict from an event', () => {
    const { wheelInputFromEvent, matchesWheelInput, isTouchpadScroll } = window.VSC.Constants;

    expect(wheelInputFromEvent({ deltaY: -100, deltaX: 0 })).toEqual({
      code: 'WheelUp',
      modifiers: undefined,
    });
    expect(wheelInputFromEvent({ deltaY: 100, deltaX: 0 }).code).toBe('WheelDown');
    expect(wheelInputFromEvent({ deltaY: 0, deltaX: -100, shiftKey: true })).toEqual({
      code: 'WheelUp',
      modifiers: { ctrl: false, alt: false, shift: true, meta: false },
    });
    // No direction, or browser zoom: never a shortcut, so never recorded either.
    expect(wheelInputFromEvent({ deltaY: 0, deltaX: 0 })).toBe(null);
    expect(wheelInputFromEvent({ deltaY: -100, ctrlKey: true })).toBe(null);

    // What the recorder stores is what the controller matches.
    const recorded = wheelInputFromEvent({ deltaY: -100, altKey: true });
    const binding = { action: 'louder', value: 0.1, ...recorded };
    expect(matchesWheelInput(binding, wheelInputFromEvent({ deltaY: -120, altKey: true }))).toBe(
      true
    );
    expect(matchesWheelInput(binding, wheelInputFromEvent({ deltaY: -120 }))).toBe(false);
    expect(matchesWheelInput(binding, wheelInputFromEvent({ deltaY: 120, altKey: true }))).toBe(
      false
    );

    expect(isTouchpadScroll({ deltaMode: 0, deltaY: -8 })).toBe(true);
    expect(isTouchpadScroll({ deltaMode: 0, deltaY: -100 })).toBe(false);
    expect(isTouchpadScroll({ deltaMode: 1, deltaY: -3 })).toBe(false);
  });
});
