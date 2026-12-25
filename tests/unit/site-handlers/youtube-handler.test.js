/**
 * Unit tests for YouTubeHandler.getControllerPosition
 * Verifies #player-controls scoping to prevent DOM promotion on main site.
 */

import {
  installChromeMock,
  cleanupChromeMock,
  resetMockStorage,
} from '../../helpers/chrome-mock.js';

describe('YouTubeHandler', () => {
  beforeEach(() => {
    installChromeMock();
    resetMockStorage();
  });

  afterEach(() => {
    cleanupChromeMock();
  });

  function buildDOM({ playerControlsIn }) {
    // Simulates: grandparent > parent(.html5-video-player) > videoContainer > video
    const grandparent = document.createElement('div');
    const parent = document.createElement('div');
    parent.className = 'html5-video-player';
    const videoContainer = document.createElement('div');
    const video = document.createElement('video');

    grandparent.appendChild(parent);
    parent.appendChild(videoContainer);
    videoContainer.appendChild(video);

    if (playerControlsIn === 'grandparent') {
      const controls = document.createElement('div');
      controls.id = 'player-controls';
      grandparent.appendChild(controls);
    } else if (playerControlsIn === 'document') {
      const controls = document.createElement('div');
      controls.id = 'player-controls';
      document.body.appendChild(controls);
    }

    document.body.appendChild(grandparent);
    return { grandparent, parent, videoContainer, video };
  }

  it('matches www.youtube.com and the privacy-enhanced embed host only', () => {
    const Handler = window.VSC.YouTubeHandler;
    expect(Handler.matches('www.youtube.com')).toBe(true);
    expect(Handler.matches('www.youtube-nocookie.com')).toBe(true);
    expect(Handler.matches('music.youtube.com')).toBe(false);
    expect(Handler.matches('example.com')).toBe(false);
  });

  it('promotes insertion to parent when #player-controls is in scoped subtree (embed)', () => {
    const handler = new window.VSC.YouTubeHandler();
    const { grandparent, videoContainer, video } = buildDOM({ playerControlsIn: 'grandparent' });

    const result = handler.getControllerPosition(videoContainer, video);

    // Should promote: videoContainer.parentElement(.html5-video-player).parentElement = grandparent
    expect(result.insertionPoint).toBe(grandparent);

    grandparent.remove();
  });

  it('does NOT promote when #player-controls exists only elsewhere in document (main site)', () => {
    const handler = new window.VSC.YouTubeHandler();
    const { grandparent, parent, videoContainer, video } = buildDOM({
      playerControlsIn: 'document',
    });

    const result = handler.getControllerPosition(videoContainer, video);

    // Should NOT promote — #player-controls is outside the scoped subtree
    expect(result.insertionPoint).toBe(parent);

    grandparent.remove();
    document.getElementById('player-controls')?.remove();
  });

  it('does not promote when no #player-controls exists at all', () => {
    const handler = new window.VSC.YouTubeHandler();
    const { grandparent, parent, videoContainer, video } = buildDOM({});

    const result = handler.getControllerPosition(videoContainer, video);

    expect(result.insertionPoint).toBe(parent);

    grandparent.remove();
  });

  it('anchors at body level on embeds when #player-controls is a fixed body child (ytm UI)', () => {
    // 2026 embed layout: the control layer is a position:fixed <body> child.
    // Anything inside #player is stuck under it, and ytp-autohide never
    // toggles, so the controller must escape to the root stacking context.
    window.history.pushState({}, '', '/embed/abc123');
    const handler = new window.VSC.YouTubeHandler();
    const { grandparent, videoContainer, video } = buildDOM({ playerControlsIn: 'document' });

    const result = handler.getControllerPosition(videoContainer, video);

    expect(result.insertionPoint).toBe(document.body);
    expect(result.insertionMethod).toBe('firstChild');

    grandparent.remove();
    document.getElementById('player-controls')?.remove();
    window.history.replaceState({}, '', '/');
  });

  it('keeps the #player promotion on embeds with the older sibling layout', () => {
    window.history.pushState({}, '', '/embed/abc123');
    const handler = new window.VSC.YouTubeHandler();
    const { grandparent, videoContainer, video } = buildDOM({ playerControlsIn: 'grandparent' });

    const result = handler.getControllerPosition(videoContainer, video);

    // No body-level layer exists, so the pre-ytm promotion still applies.
    expect(result.insertionPoint).toBe(grandparent);

    grandparent.remove();
    window.history.replaceState({}, '', '/');
  });
});

describe('YouTubeHandler native speed panel', () => {
  /** A player with YouTube's own rate state: rounds down, clamps, skips no-ops. */
  function buildPlayer() {
    const player = document.createElement('div');
    player.className = 'html5-video-player';
    player.innerHTML = `
      <video></video>
      <button class="ytp-play-button"></button>
      <div class="ytp-variable-speed-panel-content">
        <input type="range"><button class="preset"><span>1.5</span></button>
      </div>
      <variable-speed-controller-view-model>
        <input class="embed-slider" type="range"><button class="embed-preset"></button>
      </variable-speed-controller-view-model>`;
    const video = player.querySelector('video');
    let ownRate = 1;
    player.getPlaybackRate = () => ownRate;
    player.setPlaybackRate = (rate) => {
      const next = Math.min(2, Math.max(0.25, Math.floor(rate * 20 + 1e-6) / 20));
      if (next !== ownRate) {
        ownRate = next;
        video.playbackRate = next;
      }
    };
    return { player, video };
  }

  it.each([
    [1.7, 1.7],
    [1.33, 1.3],
    [3, 2],
  ])('sets the video to exactly %s and the player to %s', (speed, playerRate) => {
    const { player, video } = buildPlayer();

    new window.VSC.YouTubeHandler().handleSpeedChange(video, speed);

    expect(video.playbackRate).toBe(speed);
    expect(player.getPlaybackRate()).toBe(playerRate);
  });

  it('leaves the player alone on a silent write', () => {
    const { player, video } = buildPlayer();

    new window.VSC.YouTubeHandler().handleSpeedChange(video, 1.7, { silent: true });

    expect(video.playbackRate).toBe(1.7);
    expect(player.getPlaybackRate()).toBe(1);
  });

  it('still sets the video when the player API is missing or throws', () => {
    const handler = new window.VSC.YouTubeHandler();
    const { player, video } = buildPlayer();

    player.setPlaybackRate = () => {
      throw new Error('player not ready');
    };
    handler.handleSpeedChange(video, 1.7);
    expect(video.playbackRate).toBe(1.7);

    const bare = document.createElement('video');
    handler.handleSpeedChange(bare, 1.7);
    expect(bare.playbackRate).toBe(1.7);
  });

  it('recognizes only the controls inside the speed panel', () => {
    const handler = new window.VSC.YouTubeHandler();
    const { player } = buildPlayer();
    const matches = (selector) =>
      handler.isNativeSpeedControlEvent({ target: player.querySelector(selector) });

    expect(matches('input')).toBe(true);
    expect(matches('.preset span')).toBe(true);
    expect(matches('.embed-slider')).toBe(true);
    expect(matches('.embed-preset')).toBe(true);
    expect(matches('.ytp-play-button')).toBe(false);
    expect(matches('.ytp-variable-speed-panel-content')).toBe(false);
    expect(handler.isNativeSpeedControlEvent({ target: document })).toBe(false);
  });
});
