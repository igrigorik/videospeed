/**
 * Unit tests for DomUtils.runInBackground / yieldToPage: read-only scans run
 * below the page's own tasks, and give it a turn without jumping its queue.
 */

describe('background scheduling', () => {
  // Modules load in the shared setup's beforeAll, after this file is collected.
  const runInBackground = (task) => window.VSC.DomUtils.runInBackground(task);
  const yieldToPage = () => window.VSC.DomUtils.yieldToPage();

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('runs work as a background-priority task when the scheduler exists', async () => {
    const postTask = vi.fn((task) => Promise.resolve().then(task));
    vi.stubGlobal('scheduler', { postTask });

    await expect(runInBackground(async () => 'done')).resolves.toBe('done');

    expect(postTask).toHaveBeenCalledTimes(1);
    expect(postTask.mock.calls[0][1]).toEqual({ priority: 'background' });
  });

  it('falls back to an idle callback and still reports the outcome', async () => {
    vi.stubGlobal('scheduler', undefined);

    await expect(runInBackground(() => 'done')).resolves.toBe('done');
    await expect(
      runInBackground(async () => {
        throw new Error('scan failed');
      })
    ).rejects.toThrow('scan failed');
  });

  it('yields through scheduler.yield, which inherits the background priority', async () => {
    const yieldFn = vi.fn().mockResolvedValue();
    const postTask = vi.fn();
    vi.stubGlobal('scheduler', { yield: yieldFn, postTask });

    await yieldToPage();

    expect(yieldFn).toHaveBeenCalledTimes(1);
    expect(postTask).not.toHaveBeenCalled();
  });

  it('yields behind an empty background task where scheduler.yield is missing', async () => {
    const postTask = vi.fn((task) => Promise.resolve().then(task));
    vi.stubGlobal('scheduler', { postTask });

    await yieldToPage();

    expect(postTask).toHaveBeenCalledTimes(1);
    expect(postTask.mock.calls[0][1]).toEqual({ priority: 'background' });
  });

  it('yields on a timer when there is no scheduler at all', async () => {
    vi.stubGlobal('scheduler', undefined);
    const order = [];
    setTimeout(() => order.push('page task'), 0);

    await yieldToPage();
    order.push('scan resumes');

    expect(order).toEqual(['page task', 'scan resumes']);
  });
});
