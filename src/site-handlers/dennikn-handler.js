/**
 * Denník N handler
 *
 * Article audio uses a custom MediaElement player: the hidden <audio> lives in
 * .n3_audio_mediaelement (position:absolute; z-index:0), while the visible
 * buttons (.n3_audio_controls) are a later positioned sibling subtree.
 * A controller inside .n3_audio_mediaelement is trapped in its z-index:0
 * stacking context and painted under those buttons, so it cannot be clicked.
 * Fix: insert the controller into the outer .n3_audio container.
 */

window.VSC = window.VSC || {};

class DennikNHandler extends window.VSC.BaseSiteHandler {
  static matches() {
    return location.hostname.includes('dennikn.sk');
  }

  getControllerPosition(parent, _video) {
    const container = parent.closest?.('.n3_audio') || parent;
    return {
      insertionPoint: container,
      insertionMethod: 'firstChild',
      targetParent: container,
    };
  }
}

window.VSC.DennikNHandler = DennikNHandler;
