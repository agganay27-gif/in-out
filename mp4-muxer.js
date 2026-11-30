'use strict';

/**
 * Minimal MP4 (ISO base media) writer for a single H.264 video track.
 *
 * It takes the already encoded AVC samples, in decode order, plus the
 * AVCDecoderConfigurationRecord the encoder reported, and lays them out as
 * ftyp + mdat + moov. Everything is constant frame rate, which is what makes
 * the exported file play back smoothly instead of stalling on duplicated or
 * missing timestamps.
 */
(function (global) {
  function concatBytes(parts) {
    let total = 0;
    for (const part of parts) total += part.length;
    const output = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      output.set(part, offset);
      offset += part.length;
    }
    return output;
  }

  function bytes(...values) {
    return new Uint8Array(values);
  }

  function uint16(value) {
    return new Uint8Array([(value >> 8) & 0xff, value & 0xff]);
  }

  function uint32(value) {
    return new Uint8Array([
      (value >>> 24) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 8) & 0xff,
      value & 0xff
    ]);
  }

  function ascii(text) {
    const output = new Uint8Array(text.length);
    for (let index = 0; index < text.length; index += 1) {
      output[index] = text.charCodeAt(index) & 0xff;
    }
    return output;
  }

  function zeros(count) {
    return new Uint8Array(count);
  }

  function box(type, ...parts) {
    const body = concatBytes(parts.flat(Infinity).filter(Boolean));
    return concatBytes([uint32(8 + body.length), ascii(type), body]);
  }

  function fullBox(type, version, flags, ...parts) {
    return box(type, bytes(version, (flags >>> 16) & 0xff, (flags >>> 8) & 0xff, flags & 0xff), ...parts);
  }

  function identityMatrix() {
    return concatBytes([
      uint32(0x00010000), uint32(0), uint32(0),
      uint32(0), uint32(0x00010000), uint32(0),
      uint32(0), uint32(0), uint32(0x40000000)
    ]);
  }

  function sampleEntry(width, height, avcConfiguration) {
    return box(
      'avc1',
      zeros(6),
      uint16(1),
      zeros(16),
      uint16(width),
      uint16(height),
      uint32(0x00480000),
      uint32(0x00480000),
      uint32(0),
      uint16(1),
      zeros(32),
      uint16(0x0018),
      uint16(0xffff),
      box('avcC', avcConfiguration)
    );
  }

  function compositionOffsetsFor(samples, sampleDelta, mediaTimescale) {
    if (!samples.every((sample) => Number.isFinite(sample.timestamp))) return null;

    const offsets = samples.map((sample, index) => (
      Math.round((sample.timestamp * mediaTimescale) / 1000000) - index * sampleDelta
    ));

    let lowest = offsets[0];
    for (const offset of offsets) if (offset < lowest) lowest = offset;
    if (lowest !== 0) {
      for (let index = 0; index < offsets.length; index += 1) offsets[index] -= lowest;
    }

    return offsets.some((offset) => offset !== 0) ? offsets : null;
  }

  function cttsBox(offsets) {
    const runs = [];
    for (const offset of offsets) {
      const last = runs[runs.length - 1];
      if (last && last.offset === offset) last.count += 1;
      else runs.push({ count: 1, offset });
    }
    return fullBox(
      'ctts',
      0,
      0,
      uint32(runs.length),
      runs.map((run) => concatBytes([uint32(run.count), uint32(run.offset)]))
    );
  }

  function muxMp4(options) {
    const settings = options || {};
    const width = Math.round(Number(settings.width) || 0);
    const height = Math.round(Number(settings.height) || 0);
    const frameRate = Number(settings.frameRate) || 30;
    const samples = Array.isArray(settings.samples) ? settings.samples : [];
    const avcConfiguration = settings.decoderConfig;

    if (!width || !height) throw new Error('The export size is unknown.');
    if (samples.length === 0) throw new Error('No encoded video frames were produced.');
    if (!avcConfiguration || avcConfiguration.length === 0) {
      throw new Error('The video encoder did not provide an H.264 configuration.');
    }

    const mediaTimescale = 90000;
    const sampleDelta = Math.max(1, Math.round(mediaTimescale / frameRate));
    const mediaDuration = sampleDelta * samples.length;
    const movieDuration = Math.max(1, Math.round((samples.length * 1000) / frameRate));

    const ftyp = box(
      'ftyp',
      ascii('isom'),
      uint32(512),
      ascii('isom'),
      ascii('iso2'),
      ascii('avc1'),
      ascii('mp41')
    );
    const mdat = box('mdat', concatBytes(samples.map((sample) => sample.data)));
    const chunkOffset = ftyp.length + 8;

    const syncSamples = [];
    samples.forEach((sample, index) => {
      if (sample.key) syncSamples.push(index + 1);
    });

    // Frames are stored in decode order, so decode times are evenly spaced even
    // when the encoder reordered presentation (B-frames); ctts carries the rest.
    const compositionOffsets = compositionOffsetsFor(samples, sampleDelta, mediaTimescale);

    const stbl = box(
      'stbl',
      fullBox('stsd', 0, 0, uint32(1), sampleEntry(width, height, avcConfiguration)),
      fullBox('stts', 0, 0, uint32(1), uint32(samples.length), uint32(sampleDelta)),
      compositionOffsets ? cttsBox(compositionOffsets) : null,
      syncSamples.length > 0
        ? fullBox('stss', 0, 0, uint32(syncSamples.length), syncSamples.map((number) => uint32(number)))
        : null,
      fullBox('stsc', 0, 0, uint32(1), uint32(1), uint32(samples.length), uint32(1)),
      fullBox('stsz', 0, 0, uint32(0), uint32(samples.length), samples.map((sample) => uint32(sample.data.length))),
      fullBox('stco', 0, 0, uint32(1), uint32(chunkOffset))
    );

    const minf = box(
      'minf',
      fullBox('vmhd', 0, 1, uint16(0), uint16(0), uint16(0), uint16(0)),
      box('dinf', fullBox('dref', 0, 0, uint32(1), fullBox('url ', 0, 1))),
      stbl
    );

    const mdia = box(
      'mdia',
      fullBox('mdhd', 0, 0, uint32(0), uint32(0), uint32(mediaTimescale), uint32(mediaDuration), uint16(0x55c4), uint16(0)),
      fullBox('hdlr', 0, 0, uint32(0), ascii('vide'), zeros(12), ascii('VideoHandler'), bytes(0)),
      minf
    );

    const tkhd = fullBox(
      'tkhd',
      0,
      3,
      uint32(0),
      uint32(0),
      uint32(1),
      uint32(0),
      uint32(movieDuration),
      uint32(0),
      uint32(0),
      uint16(0),
      uint16(0),
      uint16(0),
      uint16(0),
      identityMatrix(),
      uint32(width * 65536),
      uint32(height * 65536)
    );

    const mvhd = fullBox(
      'mvhd',
      0,
      0,
      uint32(0),
      uint32(0),
      uint32(1000),
      uint32(movieDuration),
      uint32(0x00010000),
      uint16(0x0100),
      uint16(0),
      uint32(0),
      uint32(0),
      identityMatrix(),
      zeros(24),
      uint32(2)
    );

    return concatBytes([ftyp, mdat, box('moov', mvhd, box('trak', tkhd, mdia))]);
  }

  const api = { muxMp4 };
  if (typeof module === 'object' && module !== null && module.exports) {
    module.exports = api;
  } else {
    global.ZoomLoopMp4 = api;
  }
})(typeof globalThis === 'object' ? globalThis : window);
