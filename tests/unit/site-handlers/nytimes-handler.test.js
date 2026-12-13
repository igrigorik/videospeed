/**
 * Unit tests for NYTimesHandler:
 * - Real Betamax player videos (`loop && muted && !controls` inside
 *   `<nyt-betamax>` with overlay controls or `data-testid="feed-player"`)
 *   bypass the generic gif-video filter, while cover-only promo cards and
 *   loose gif-like videos remain ignored.
 * - Controller placement promotes to the video's own
 *   `[data-testid="betamax-player"]` ancestor and anchors `:host` in its 2/2
 *   grid cell via the controller's own shadow stylesheet.
 */

import {
  installChromeMock,
  cleanupChromeMock,
  resetMockStorage,
} from '../../helpers/chrome-mock.js';

function gifLikeVideo() {
  const video = document.createElement('video');
  video.loop = true;
  video.muted = true;
  return video;
}

function createBetamax({
  hostTag = 'nyt-betamax',
  mode = 'standalone', // 'standalone' | 'feed' | 'promo'
  withContainer = true,
  pooled = false,
  parent = document.body,
} = {}) {
  const host = document.createElement(hostTag);
  host.appendChild(document.createElement('nyt-betamax-cover'));
  if (mode === 'standalone') {
    host.appendChild(document.createElement('nyt-betamax-overlay-controls'));
  } else if (mode === 'feed') {
    host.setAttribute('data-testid', 'feed-player');
  }

  const root = host.attachShadow({ mode: 'open' });
  const container = withContainer ? document.createElement('div') : null;
  if (container) {
    container.setAttribute('data-testid', 'betamax-player');
    root.appendChild(container);
  }

  const videoWrapper = document.createElement('div');
  (container || root).appendChild(videoWrapper);

  let videoParent = videoWrapper;
  if (pooled) {
    const poolContainer = document.createElement('div');
    poolContainer.setAttribute('data-testid', 'pool-render-container');
    const poolTarget = document.createElement('span');
    poolContainer.appendChild(poolTarget);
    videoWrapper.appendChild(poolContainer);
    videoParent = poolTarget;
  }

  const video = gifLikeVideo();
  videoParent.appendChild(video);
  parent.appendChild(host);
  return { host, root, container, videoWrapper, videoParent, video };
}

describe('NYTimesHandler', () => {
  let manager;
  let previousHandler;

  beforeEach(() => {
    installChromeMock();
    resetMockStorage();
    manager = window.VSC.siteHandlerManager;
    previousHandler = manager.currentHandler;
    manager.currentHandler = null;
  });

  afterEach(() => {
    manager.cleanup();
    manager.currentHandler = previousHandler;
    cleanupChromeMock();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it('is selected on nytimes.com and its subdomains', () => {
    for (const hostname of ['nytimes.com', 'www.nytimes.com', 'cooking.nytimes.com']) {
      manager.cleanup();
      vi.stubGlobal('location', { hostname });
      expect(manager.getCurrentHandler()).toBeInstanceOf(window.VSC.NYTimesHandler);
    }
  });

  it('is not selected on look-alike hosts', () => {
    for (const hostname of ['nytimes.com.example.org', 'notnytimes.com']) {
      manager.cleanup();
      vi.stubGlobal('location', { hostname });
      expect(manager.getCurrentHandler()).not.toBeInstanceOf(window.VSC.NYTimesHandler);
    }
  });

  it('keeps muted looping betamax player videos in standalone and feed modes', () => {
    vi.stubGlobal('location', { hostname: 'www.nytimes.com' });
    expect(manager.shouldIgnoreVideo(createBetamax({ mode: 'standalone' }).video)).toBe(false);
    expect(manager.shouldIgnoreVideo(createBetamax({ mode: 'feed', pooled: true }).video)).toBe(
      false
    );
  });

  it('ignores cover-only betamax promo thumbnails and videos outside betamax-player', () => {
    vi.stubGlobal('location', { hostname: 'www.nytimes.com' });
    expect(manager.shouldIgnoreVideo(createBetamax({ mode: 'promo' }).video)).toBe(true);
    expect(manager.shouldIgnoreVideo(createBetamax({ withContainer: false }).video)).toBe(true);
  });

  it('still ignores gif-like videos outside <nyt-betamax>', () => {
    vi.stubGlobal('location', { hostname: 'www.nytimes.com' });
    const loose = gifLikeVideo();
    document.body.appendChild(loose);
    expect(manager.shouldIgnoreVideo(loose)).toBe(true);
    expect(manager.shouldIgnoreVideo(createBetamax({ hostTag: 'nyt-other-thing' }).video)).toBe(
      true
    );
  });

  it('leaves the gif-video filter unchanged on other sites', () => {
    vi.stubGlobal('location', { hostname: 'example.com' });
    expect(manager.shouldIgnoreVideo(createBetamax().video)).toBe(true);
  });

  it('preserves the default gif-video filter across BaseSiteHandler and every registered handler', () => {
    const handlers = [window.VSC.BaseSiteHandler, ...manager.availableHandlers];
    for (const HandlerClass of handlers) {
      const bareGif = gifLikeVideo();
      document.body.appendChild(bareGif);
      expect(
        new HandlerClass().shouldIgnoreVideo(bareGif),
        `${HandlerClass.name}.shouldIgnoreVideo must preserve BaseSiteHandler's gif-video filter`
      ).toBe(true);
      bareGif.remove();
    }
  });

  it('discovers both light-DOM audio and nested betamax videos via scanDeep', async () => {
    vi.stubGlobal('location', { hostname: 'www.nytimes.com' });
    const lightAudio = document.createElement('audio');
    document.body.appendChild(lightAudio);
    const { video: articleVideo } = createBetamax({ mode: 'standalone' });

    const feed = document.createElement('nyt-video-feed');
    const feedRoot = feed.attachShadow({ mode: 'open' });
    document.body.appendChild(feed);
    const { video: feedVideo } = createBetamax({ mode: 'feed', pooled: true, parent: feedRoot });

    const observer = new window.VSC.MediaElementObserver(
      { settings: { audioBoolean: true } },
      manager
    );
    const lightFound = observer.scanForMediaLight(document);
    const deepFound = [];
    await observer.scanDeep(document, {
      onMedia: (media) => {
        if (!manager.shouldIgnoreVideo(media)) {
          deepFound.push(media);
        }
      },
      onShadowRoot: () => {},
      onCustomElement: () => {},
    });

    expect(lightFound).toContain(lightAudio);
    expect(deepFound).toEqual(expect.arrayContaining([lightAudio, articleVideo, feedVideo]));
  });

  it('promotes controller insertion to the video’s own [data-testid="betamax-player"] with :host grid CSS', async () => {
    vi.stubGlobal('location', { hostname: 'www.nytimes.com' });
    const config = window.VSC.videoSpeedConfig;
    await config.load();
    const eventManager = new window.VSC.EventManager(config, null);
    const actionHandler = new window.VSC.ActionHandler(config, eventManager);
    eventManager.actionHandler = actionHandler;

    const player = createBetamax({ pooled: true });
    Object.defineProperty(player.video, 'readyState', { value: 4, configurable: true });
    // Prepend a decoy container in the same shadow root to ensure closest()
    // resolves the video's own ancestor rather than the first match in root.
    const decoy = document.createElement('div');
    decoy.setAttribute('data-testid', 'betamax-player');
    player.root.insertBefore(decoy, player.container);

    const controller = new window.VSC.VideoController(
      player.video,
      player.videoParent,
      config,
      actionHandler
    );

    expect(controller.div.parentElement).toBe(player.container);
    const shadowStyle = controller.div.shadowRoot.querySelector('style').textContent;
    expect(shadowStyle).toContain('grid-area: 2 / 2 / 2 / 2');
    expect(shadowStyle).toContain('place-self: start');

    controller.remove();
    eventManager.cleanup();
  });

  it('falls back to default placement without hostCSS when betamax-player is absent or media is light-DOM', () => {
    vi.stubGlobal('location', { hostname: 'www.nytimes.com' });
    const missingContainer = createBetamax({ withContainer: false });
    expect(
      manager.getControllerPosition(missingContainer.videoParent, missingContainer.video)
    ).toEqual({
      insertionPoint: missingContainer.videoParent,
      insertionMethod: 'firstChild',
      targetParent: missingContainer.videoParent,
    });

    const wrapper = document.createElement('div');
    const audio = document.createElement('audio');
    wrapper.appendChild(audio);
    document.body.appendChild(wrapper);
    expect(manager.getControllerPosition(wrapper, audio)).toEqual({
      insertionPoint: wrapper,
      insertionMethod: 'firstChild',
      targetParent: wrapper,
    });
  });
});
