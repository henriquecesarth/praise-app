import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MinistryAudioPlayback, MinistryAudioTrack } from './ministry-audio-contract';
import { prepareMinistryMixerTracks } from './ministry-audio-files';
import { describeMultitrackFiles, inspectTrackMp3, summarizeTracks, validateTrackNames } from './multitrack-files';
import { suggestTrackName, uniqueTrackName } from './multitrack-names';
import { SixStemWebAudioMixerController } from './separation/six-stem-mixer';
import { computeSha256Hex, encodeStereoPcm16Wav } from './separation/demucs-onnx-separator';
import { polyfillBlobArrayBuffer } from './local-separation-fixtures';

// The same files the backend validator is tested with.
const fixtures = (JSON.parse(readFileSync(resolve(__dirname, '../../../shared/fixtures/ministry-audio-multitrack-v3/real-cases.json'), 'utf8')) as
  Array<{ name: string; manifest: MinistryAudioTrack; base64: string }>)
  .map((entry) => ({ ...entry, bytes: new Uint8Array(Buffer.from(entry.base64, 'base64')) }));

const fileOf = (bytes: Uint8Array, name: string) => {
  const file = new File([bytes as Uint8Array<ArrayBuffer>], name);
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.slice().buffer });
  return file;
};
const wav = (frames: number, sampleRate = 8000, level = 0) =>
  encodeStereoPcm16Wav({ sampleRate, left: new Float32Array(frames).fill(level), right: new Float32Array(frames).fill(level) });
const describeFiles = (files: Array<[string, Uint8Array]>) =>
  describeMultitrackFiles(files.map(([name, bytes]) => ({ name, file: fileOf(bytes, `${name}.bin`) })), new AbortController().signal);

describe('imported multitrack files', () => {
  it.each(fixtures)('describes $name exactly as the server verifies it', async ({ manifest, bytes }) => {
    polyfillBlobArrayBuffer();
    const described = await describeFiles([['Voz', bytes], ['Click', bytes]]);
    expect(described).toEqual([manifest, { ...manifest, id: 't2', name: 'Click' }]);
  });

  it('does not summarize a set that the publication would refuse', () => {
    const track = (seconds: number) => ({ codec: 'pcm_s16le' as const, sampleRate: 8000, frames: 8000 * seconds });
    expect(summarizeTracks([track(600), track(600)])).toMatchObject({ duration: '10:00' });
    expect(summarizeTracks([track(660), track(660)])).toBeNull();
    expect(summarizeTracks([track(10), null])).toBeNull();
    expect(summarizeTracks([track(10)])).toBeNull();
  });

  it('suggests names from exported file names', () => {
    expect(suggestTrackName('Grande é o Senhor-vocals-G major-120bpm-440hz.mp3')).toBe('Voz');
    expect(suggestTrackName('Song - Acoustic Guitar.wav')).toBe('Violão');
    expect(suggestTrackName('song_guitar.mp3')).toBe('Guitarra');
    expect(suggestTrackName('Drum Song-bass.mp3')).toBe('Baixo');
    expect(suggestTrackName('metrônomo.mp3')).toBe('Click');
    expect(suggestTrackName('Cordas.mp3')).toBe('Cordas');
    expect(uniqueTrackName('Voz', ['voz', 'Voz 2'])).toBe('Voz 3');
  });

  it('suggests a name for every track of a Moises export, ignoring words of the song title', () => {
    const moises = (instrument: string) => suggestTrackName(`Piano Bass - Autor-${instrument}-E major-70bpm-441hz.mp3`);
    expect(['Lead Vocals', 'Background Vocals', 'Drums', 'Bass', 'Guitars', 'Piano', 'Keys', 'Strings', 'Other'].map(moises))
      .toEqual(['Voz', 'Backing vocal', 'Bateria', 'Baixo', 'Guitarra', 'Piano', 'Teclado', 'Cordas', 'Outros']);
    expect(moises('Brass')).toBe('Brass');
    expect(suggestTrackName('Song-Drums-F# minor-120bpm-440hz.wav')).toBe('Bateria');
  });

  it('refuses bad names, mixed formats, other rates, long gaps and unsupported files with a clear message', async () => {
    expect(() => validateTrackNames(['a'])).toThrow('de 2 a 10');
    expect(() => validateTrackNames(['a', ' '])).toThrow('faixa 2');
    expect(() => validateTrackNames(['Voz', 'voz'])).toThrow('duas faixas');
    const mp3 = fixtures[0]!.bytes;
    await expect(describeFiles([['Voz', mp3], ['Click', wav(100)]])).rejects.toThrow('o formato é WAV, mas a faixa “Voz” é MP3');
    await expect(describeFiles([['Voz', wav(100)], ['Click', wav(100, 16000)]])).rejects.toThrow('16000 Hz');
    await expect(describeFiles([['Voz', wav(8000)], ['Click', wav(9601)]])).rejects.toThrow('As durações não batem');
    await expect(describeFiles([['Voz', wav(100)], ['Click', new Uint8Array(200).fill(7)]])).rejects.toThrow('não é MP3 nem WAV');
    const mono = wav(100).slice();
    new DataView(mono.buffer).setUint16(22, 1, true);
    await expect(describeFiles([['Voz', mono], ['Click', wav(100)]])).rejects.toThrow('Faixa “Voz”');
  });

  it('accepts a difference of up to 0.2 s and plays every track with the length of the longest', async () => {
    polyfillBlobArrayBuffer();
    const bytes = [wav(8000, 8000, 0.25), wav(9600, 8000, 0.5)];
    const stems = await describeFiles([['Voz', bytes[0]!], ['Click', bytes[1]!]]);
    const playback: MinistryAudioPlayback = {
      manifest: { schemaVersion: 3, recordingId: 'r', recordingVersion: 'v', model: { id: 'imported', version: '1' }, stems },
      tracks: stems.map(({ id }) => ({ id, url: '' })), expiresAt: 0,
    };
    const prepared = prepareMinistryMixerTracks('r', playback, async (stem) => bytes[Number(stem.id.slice(1)) - 1]!);
    const outputs = await Promise.all(prepared.map(async (track) => ({ ...track, wavBytes: await track.wavBytes() })));
    expect(outputs.map((track) => [track.id, track.labelPtBr, track.totalFrames, track.wavBytes.byteLength])).toEqual([
      ['t1', 'Voz', 9600, 44 + 9600 * 4], ['t2', 'Click', 9600, 44 + 9600 * 4],
    ]);
    const first = new DataView(outputs[0]!.wavBytes.buffer);
    expect([first.getInt16(44, true) !== 0, first.getInt16(44 + 8500 * 4, true)]).toEqual([true, 0]);
  });

  it('decodes MP3 tracks at the published rate and refuses bytes that differ from the manifest', async () => {
    const source = fixtures[0]!.bytes;
    const format = inspectTrackMp3(source);
    const track = (id: string, name: string): MinistryAudioTrack => ({
      id, name, ...format, durationSeconds: format.frames / format.sampleRate, sizeBytes: source.byteLength, sha256: '',
    });
    const sha256 = await computeSha256Hex(source);
    const stems = [{ ...track('t1', 'Voz'), sha256 }, { ...track('t2', 'Click'), sha256: '0'.repeat(64) }];
    const playback: MinistryAudioPlayback = {
      manifest: { schemaVersion: 3, recordingId: 'r', recordingVersion: 'v', model: { id: 'imported', version: '1' }, stems },
      tracks: stems.map(({ id }) => ({ id, url: '' })), expiresAt: 0,
    };
    const channel = new Float32Array(format.frames - 10).fill(0.5);
    const prepared = prepareMinistryMixerTracks('r', playback, async () => source, {
      trackDecoder: { decode: async (_bytes, rate) => ({ sampleRate: rate, numberOfChannels: 1, length: channel.length, getChannelData: () => channel }) },
    });
    const decoded = new DataView((await prepared[0]!.wavBytes()).buffer);
    expect(decoded.byteLength).toBe(44 + format.frames * 4);
    expect([decoded.getInt16(44, true), decoded.getInt16(46, true), decoded.getInt16(decoded.byteLength - 4, true)]).toEqual([16384, 16384, 0]);
    await expect(prepared[1]!.wavBytes()).rejects.toThrow('não corresponde ao arquivo publicado');
  });

  it('loads 2 to 10 named tracks into the mixer, in order', async () => {
    polyfillBlobArrayBuffer();
    const mixer = new SixStemWebAudioMixerController({
      createAudioContext: () => ({
        currentTime: 0, state: 'running', destination: {},
        createGain: () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} }),
        createBuffer: (_channels: number, length: number) => {
          const data = [new Float32Array(length), new Float32Array(length)];
          return { getChannelData: (channel: number) => data[channel]! };
        },
      }) as never,
      yieldToMainThread: async () => {},
      enableWavDownloads: false,
    });
    const inputs = Array.from({ length: 10 }, (_, index) => ({ id: `t${index + 1}`, labelPtBr: `Faixa ${index + 1}`, sampleRate: 8000, wavBytes: wav(100) }));
    const snapshot = await mixer.loadStems(inputs);
    expect(snapshot.error).toBeNull();
    expect(snapshot.orderedStems.map((stem) => stem.labelPtBr)).toEqual(inputs.map((input) => input.labelPtBr));
    expect(mixer.setStemSolo('t10', true).orderedStems.filter((stem) => stem.isAudible).map((stem) => stem.id)).toEqual(['t10']);
    expect((await mixer.loadStems(inputs.slice(0, 2))).orderedStems).toHaveLength(2);
    expect((await mixer.loadStems(inputs.slice(0, 1))).state).toBe('error');
  });
});
