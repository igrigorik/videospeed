import os from 'os';
import path from 'path';
import fs from 'fs-extra';
import { ZipArchive } from 'archiver';
import {
  findSuccessfulCiRun,
  inspectReleaseZip,
  parseGitHubRepo,
  parseRemoteTagRefs,
  prepareReleaseNotes,
} from '../../../scripts/github-release.js';
import { readZip } from '../../../scripts/zip-reader.js';

const temporaryDirectories = [];

async function createZip(entries) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vsc-release-test-'));
  temporaryDirectories.push(directory);
  const zipPath = path.join(directory, 'release.zip');
  const output = fs.createWriteStream(zipPath);
  const archive = new ZipArchive({ zlib: { level: 9 } });
  const done = new Promise((resolve, reject) => {
    output.on('close', resolve);
    archive.on('error', reject);
  });

  archive.pipe(output);
  for (const [name, contents] of Object.entries(entries)) {
    archive.append(contents, { name });
  }
  await archive.finalize();
  await done;
  return zipPath;
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.remove(directory)));
});

describe('GitHub release helpers', () => {
  it('removes repository-only title and status lines from curated notes', () => {
    const source = [
      '# Release 0.11.0',
      '',
      'Status: Released 2026-08-01.',
      '',
      '## Playback',
      '',
      '- Fixed playback.',
      '',
    ].join('\r\n');

    expect(prepareReleaseNotes(source)).toBe('## Playback\n\n- Fixed playback.\n');
  });

  it('derives the GitHub repository from HTTPS and SSH origin URLs', () => {
    expect(parseGitHubRepo('https://github.com/igrigorik/videospeed.git')).toBe(
      'igrigorik/videospeed'
    );
    expect(parseGitHubRepo('git@github.com:igrigorik/videospeed.git')).toBe('igrigorik/videospeed');
    expect(parseGitHubRepo('ssh://git@github.com/igrigorik/videospeed.git')).toBe(
      'igrigorik/videospeed'
    );
  });

  it('rejects lookalike hosts and malformed GitHub paths', () => {
    expect(parseGitHubRepo('https://notgithub.com/igrigorik/videospeed.git')).toBeNull();
    expect(parseGitHubRepo('https://github.com/igrigorik/videospeed/extra.git')).toBeNull();
  });

  it('keeps direct and peeled remote tag refs distinct', () => {
    const output = ['aaaaaaaa refs/tags/v0.11.0', 'bbbbbbbb refs/tags/v0.11.0^{}'].join('\n');

    expect(parseRemoteTagRefs(output, 'v0.11.0')).toEqual({
      direct: 'aaaaaaaa',
      peeled: 'bbbbbbbb',
    });
  });

  it('does not mistake a lightweight tag for an annotated tag', () => {
    expect(parseRemoteTagRefs('aaaaaaaa refs/tags/v0.11.0', 'v0.11.0')).toEqual({
      direct: 'aaaaaaaa',
      peeled: null,
    });
  });

  it('selects only successful push CI for the exact commit', () => {
    const runs = [
      { headSha: 'target', event: 'pull_request', status: 'completed', conclusion: 'success' },
      { headSha: 'other', event: 'push', status: 'completed', conclusion: 'success' },
      { headSha: 'target', event: 'push', status: 'completed', conclusion: 'success' },
    ];

    expect(findSuccessfulCiRun(runs, 'target')).toBe(runs[2]);
  });

  it('validates the embedded manifest version and release contents', async () => {
    const zipPath = await createZip({
      'manifest.json': JSON.stringify({ version: '0.11.0' }),
      'inject.js': 'console.log("release");',
    });

    const result = inspectReleaseZip(zipPath, '0.11.0');
    expect(result.manifest.version).toBe('0.11.0');
    expect(result.entries).toContain('inject.js');
    expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects wrong-version archives and source maps', async () => {
    const wrongVersion = await createZip({
      'manifest.json': JSON.stringify({ version: '0.10.2' }),
    });
    const sourceMap = await createZip({
      'manifest.json': JSON.stringify({ version: '0.11.0' }),
      'inject.js.map': '{}',
    });

    expect(() => inspectReleaseZip(wrongVersion, '0.11.0')).toThrow(
      'manifest version is 0.10.2, expected 0.11.0'
    );
    expect(() => inspectReleaseZip(sourceMap, '0.11.0')).toThrow(
      'source maps must not be published'
    );
  });

  it('rejects an archive whose entry data is corrupted', async () => {
    const zipPath = await createZip({
      'manifest.json': JSON.stringify({ version: '0.11.0' }),
      'inject.js': 'console.log("release");'.repeat(50),
    });
    const archive = await fs.readFile(zipPath);
    // Flip a byte inside the first entry's data, past its 30-byte local header.
    const nameLength = archive.readUInt16LE(26);
    const extraLength = archive.readUInt16LE(28);
    archive[30 + nameLength + extraLength + 2] ^= 0xff;
    await fs.writeFile(zipPath, archive);

    expect(() => inspectReleaseZip(zipPath, '0.11.0')).toThrow(/Invalid zip/);
  });

  it('rejects files that are not zip archives', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vsc-release-test-'));
    temporaryDirectories.push(directory);
    const notZip = path.join(directory, 'release.zip');
    await fs.writeFile(notZip, 'not a zip archive at all');

    expect(() => inspectReleaseZip(notZip, '0.11.0')).toThrow(/end of central directory/);
  });
});

describe('readZip', () => {
  it('reads every entry name and its decompressed contents', async () => {
    const zipPath = await createZip({
      'manifest.json': '{"version":"1.0.0"}',
      'src/content/inject.js': 'x'.repeat(4096),
    });
    const files = readZip(await fs.readFile(zipPath));

    expect([...files.keys()]).toEqual(['manifest.json', 'src/content/inject.js']);
    expect(files.get('manifest.json').toString()).toBe('{"version":"1.0.0"}');
    expect(files.get('src/content/inject.js').toString()).toBe('x'.repeat(4096));
  });
});
