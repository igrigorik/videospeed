import zlib from 'zlib';

// Minimal ZIP reader for release verification. It replaces the external
// `unzip` binary, which is not guaranteed to be on PATH (the Windows CI image
// dropped it), with an in-process check that holds to the same bar as
// `unzip -t`: every entry must decompress and match its stored CRC-32 and size.
//
// Scope is deliberately narrow: the archives we read are our own release zips
// (small, single-disk, stored or deflated). Anything outside that shape is an
// error rather than a best-effort read, so an unexpected archive fails release
// verification instead of being half-checked.

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_MIN_SIZE = 22;
const MAX_COMMENT_SIZE = 0xffff;

function fail(message) {
  throw new Error(`Invalid zip: ${message}`);
}

function findEndOfCentralDirectory(buffer) {
  const lowest = Math.max(0, buffer.length - EOCD_MIN_SIZE - MAX_COMMENT_SIZE);
  for (let offset = buffer.length - EOCD_MIN_SIZE; offset >= lowest; offset--) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) {
      return offset;
    }
  }
  return fail('end of central directory not found');
}

function readEntryData(buffer, entry) {
  const { name, method, compressedSize, size, crc, localOffset } = entry;
  if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) {
    fail(`bad local header for ${name}`);
  }
  const dataStart =
    localOffset +
    30 +
    buffer.readUInt16LE(localOffset + 26) +
    buffer.readUInt16LE(localOffset + 28);
  const dataEnd = dataStart + compressedSize;
  if (dataEnd > buffer.length) {
    fail(`${name} extends past end of archive`);
  }

  const raw = buffer.subarray(dataStart, dataEnd);
  let data;
  if (method === 0) {
    data = raw;
  } else if (method === 8) {
    try {
      data = zlib.inflateRawSync(raw);
    } catch (error) {
      fail(`${name} does not decompress (${error.message})`);
    }
  } else {
    fail(`${name} uses unsupported compression method ${method}`);
  }

  if (data.length !== size || zlib.crc32(data) >>> 0 !== crc) {
    fail(`${name} fails its CRC/size check`);
  }
  return data;
}

// Returns a Map of entry name -> contents (Buffer), in central directory order.
// Throws if the archive is malformed or any entry fails its integrity check.
export function readZip(buffer) {
  if (buffer.length < EOCD_MIN_SIZE) {
    fail('file is too small');
  }
  const eocd = findEndOfCentralDirectory(buffer);
  const diskNumber = buffer.readUInt16LE(eocd + 4);
  const entryCount = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);

  if (diskNumber !== 0) {
    fail('multi-disk archives are not supported');
  }
  if (entryCount === 0xffff || centralOffset === 0xffffffff || centralSize === 0xffffffff) {
    fail('ZIP64 archives are not supported');
  }
  if (centralOffset + centralSize > eocd) {
    fail('central directory overlaps end record');
  }

  const entries = new Map();
  let offset = centralOffset;
  for (let i = 0; i < entryCount; i++) {
    if (offset + 46 > eocd || buffer.readUInt32LE(offset) !== CENTRAL_SIGNATURE) {
      fail(`bad central directory header at entry ${i}`);
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    // Bit 11 marks UTF-8 names; without it the spec says CP437, which agrees
    // with latin1 for the ASCII paths a release contains.
    const name = buffer
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString(flags & 0x800 ? 'utf8' : 'latin1');
    const entry = {
      name,
      method: buffer.readUInt16LE(offset + 10),
      crc: buffer.readUInt32LE(offset + 16),
      compressedSize: buffer.readUInt32LE(offset + 20),
      size: buffer.readUInt32LE(offset + 24),
      localOffset: buffer.readUInt32LE(offset + 42),
    };

    if (flags & 0x1) {
      fail(`${name} is encrypted`);
    }
    if (entries.has(name)) {
      fail(`duplicate entry ${name}`);
    }
    entries.set(name, readEntryData(buffer, entry));
    offset += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}
