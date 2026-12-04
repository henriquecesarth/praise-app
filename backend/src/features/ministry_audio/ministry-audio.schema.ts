import { z } from 'zod';
import { AppError } from '../../middleware/error-handler';
import { SAFE_VERSION_ID_REGEX } from '../smart_chords/smart_chord_version';
import {
  CODEC_PROFILES, MAX_MP3_ALIGNMENT_FRAMES, MAX_WAV_EXTRA_BYTES, MP3_CBR256_BITRATE_KBPS, MP3_SAMPLE_RATES,
  MPEG_L3_SAMPLES_PER_FRAME, PCM_MAX_SECONDS, isPublishableCodec, mp3MinFrameBytes, mp3SizeBounds,
} from './audio-codec';

/** The six fixed ids of manifest schemaVersion 1 and 2. */
export const STEM_IDS = ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'] as const;
export const MIN_TRACKS = 2;
export const MAX_TRACKS = 10;
/** Largest difference between the longest and the shortest track of an imported multitrack. */
export const MAX_TRACK_SKEW_SECONDS = 0.2;
export const MAX_TRACK_NAME_LENGTH = 40;
export const MAX_UPLOAD_SECONDS = PCM_MAX_SECONDS;
export const MAX_STEM_BYTES = 44 + 48_000 * MAX_UPLOAD_SECONDS * 4;
export { MAX_WAV_EXTRA_BYTES };
/** An imported WAV keeps its own chunks, so its file may exceed the canonical size by the allowed extras. */
export const MAX_WAV_TRACK_BYTES = 48_000 * MAX_UPLOAD_SECONDS * 4 + 2 * MAX_WAV_EXTRA_BYTES;
/** Positional ids of imported tracks (manifest schemaVersion 3): t1 is the first track the admin listed. */
export const TRACK_IDS = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 't10'] as const;
const canonicalStemIdSchema = z.enum(STEM_IDS);
/** Any id a route or a storage key may carry; the manifest of the recording decides which ones actually exist. */
export const stemIdSchema = z.union([canonicalStemIdSchema, z.enum(TRACK_IDS)]);
export const ministryIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const recordingIdSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const MAX_DIRECT_ATTEMPTS = 3;
export const completeStemSchema = z.object({
  attempt: z.number().int().min(1).max(MAX_DIRECT_ATTEMPTS),
}).strict();

const metadata = {
  title: z.string().trim().min(1).max(160),
  artist: z.string().trim().max(160),
  version: z.string().trim().min(1).max(120),
};
export const metadataSchema = z.object(metadata).strict();
export const stemSchema = z.object({
  id: canonicalStemIdSchema,
  codec: z.literal('pcm_s16le'),
  sampleRate: z.number().int().min(8000).max(48_000),
  channels: z.literal(2),
  durationSeconds: z.number().positive().max(MAX_UPLOAD_SECONDS),
  frames: z.number().int().positive().max(48_000 * MAX_UPLOAD_SECONDS),
  sizeBytes: z.number().int().min(48).max(MAX_STEM_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict().refine(
  (stem) => stem.sizeBytes === 44 + stem.frames * 4 &&
    Math.abs(stem.durationSeconds - stem.frames / stem.sampleRate) <= 1e-8 &&
    stem.frames <= stem.sampleRate * MAX_UPLOAD_SECONDS,
  'Tamanho, duração ou número de frames incompatíveis com o WAV.'
);

export const uploadSchema = z.object({
  ...metadata,
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
  confirmed: z.literal(true),
  model: z.object({
    id: z.string().trim().min(1).max(120),
    version: z.string().trim().min(1).max(120),
  }).strict(),
  stems: z.array(stemSchema).length(STEM_IDS.length).refine(
    (stems) => new Set(stems.map(({ id }) => id)).size === STEM_IDS.length &&
      stems.every((stem) =>
        stem.sampleRate === stems[0].sampleRate && stem.frames === stems[0].frames),
    'Informe uma faixa de cada tipo, com a mesma taxa e quantidade de frames.'
  ),
}).strict();

// ---- Manifest schemaVersion 2 (additive; schemaVersion 1 above is untouched) ----

export const mp3AlignmentSchema = z.object({
  /** Priming frames at stem.sampleRate that precede the canonical timeline in the decoded stream. */
  encoderDelayFrames: z.number().int().min(0).max(MAX_MP3_ALIGNMENT_FRAMES),
  /** Frames after the canonical timeline in the decoded stream (end padding to discard). */
  paddingFrames: z.number().int().min(0).max(MAX_MP3_ALIGNMENT_FRAMES),
  /** MPEG audio frames excluding the Info frame. Server must count them from bytes. */
  mpegAudioFrames: z.number().int().positive().max(
    Math.ceil((CODEC_PROFILES.mp3_cbr256.maxFrames + 2 * MAX_MP3_ALIGNMENT_FRAMES) / MPEG_L3_SAMPLES_PER_FRAME)),
  /** An Info/Xing frame must be present so gapless-aware decoders skip priming. */
  infoFrame: z.literal(true),
}).strict();

export const mp3StemSchema = z.object({
  id: canonicalStemIdSchema,
  codec: z.literal('mp3_cbr256'),
  sampleRate: z.union(MP3_SAMPLE_RATES.map((rate) => z.literal(rate)) as [z.ZodLiteral<44_100>, z.ZodLiteral<48_000>]),
  channels: z.literal(2),
  bitrateKbps: z.literal(MP3_CBR256_BITRATE_KBPS),
  /** Canonical timeline length: the frames of the original PCM at sampleRate, after trimming. */
  frames: z.number().int().positive().max(CODEC_PROFILES.mp3_cbr256.maxFrames),
  durationSeconds: z.number().positive().max(CODEC_PROFILES.mp3_cbr256.maxSeconds),
  sizeBytes: z.number().int().positive().max(CODEC_PROFILES.mp3_cbr256.maxBytes),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  alignment: mp3AlignmentSchema,
}).strict().superRefine((stem, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
  const { alignment } = stem;
  if (stem.frames > stem.sampleRate * CODEC_PROFILES.mp3_cbr256.maxSeconds ||
      Math.abs(stem.durationSeconds - stem.frames / stem.sampleRate) > 1e-8) {
    issue('Duração ou frames incompatíveis com a taxa de amostragem.');
  }
  if (alignment.encoderDelayFrames + stem.frames + alignment.paddingFrames !==
      alignment.mpegAudioFrames * MPEG_L3_SAMPLES_PER_FRAME) {
    issue('Atraso, frames e corte não fecham com a contagem de frames MPEG.');
  }
  const bounds = mp3SizeBounds(stem.sampleRate, alignment.mpegAudioFrames);
  if (stem.sizeBytes < bounds.min || stem.sizeBytes > bounds.max) {
    issue('Tamanho incompatível com MP3 CBR 256 kbps e a contagem de frames MPEG.');
  }
});

export const stemV2Schema = z.union([stemSchema, mp3StemSchema]);

export type StemV2 = z.infer<typeof stemV2Schema>;

function homogeneousStems(stems: StemV2[]): boolean {
  const first = stems[0];
  if (new Set(stems.map(({ id }) => id)).size !== STEM_IDS.length) return false;
  return stems.every((stem) => {
    if (stem.codec !== first.codec || stem.sampleRate !== first.sampleRate || stem.frames !== first.frames) return false;
    if (stem.codec === 'mp3_cbr256' && first.codec === 'mp3_cbr256') {
      return stem.alignment.encoderDelayFrames === first.alignment.encoderDelayFrames &&
        stem.alignment.paddingFrames === first.alignment.paddingFrames &&
        stem.alignment.mpegAudioFrames === first.alignment.mpegAudioFrames;
    }
    return true;
  });
}

export const uploadV2Schema = z.object({
  ...metadata,
  schemaVersion: z.literal(2),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
  confirmed: z.literal(true),
  model: z.object({
    id: z.string().trim().min(1).max(120),
    version: z.string().trim().min(1).max(120),
  }).strict(),
  stems: z.array(stemV2Schema).length(STEM_IDS.length).refine(
    homogeneousStems,
    'Informe uma faixa de cada tipo, com o mesmo codec, taxa, frames e alinhamento.'
  ),
}).strict();

// ---- Manifest schemaVersion 3: imported multitracks, 2 to 10 named tracks, published exactly as sent ----

const trackName = z.string().trim().min(1).max(MAX_TRACK_NAME_LENGTH)
  .refine((name) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name), 'O nome da faixa tem caracteres inválidos.');
const trackBase = {
  id: z.enum(TRACK_IDS),
  name: trackName,
  /** Length of the track's own timeline; shorter tracks are completed with silence by the players. */
  frames: z.number().int().positive(),
  durationSeconds: z.number().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
};

export const wavTrackSchema = z.object({
  ...trackBase,
  codec: z.literal('pcm_s16le'),
  sampleRate: z.number().int().min(8000).max(48_000),
  channels: z.literal(2),
  /** Byte offset of the first PCM frame; the server confirms it by walking the RIFF chunks. */
  dataOffset: z.number().int().min(44).max(MAX_WAV_EXTRA_BYTES).refine((offset) => offset % 2 === 0, 'Início do áudio inválido.'),
  sizeBytes: z.number().int().min(48).max(MAX_WAV_TRACK_BYTES),
}).strict().superRefine((track, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (track.frames > track.sampleRate * MAX_UPLOAD_SECONDS ||
      Math.abs(track.durationSeconds - track.frames / track.sampleRate) > 1e-8) {
    issue('Duração ou frames incompatíveis com a taxa de amostragem.');
  }
  const trailing = track.sizeBytes - track.dataOffset - track.frames * 4;
  if (trailing < 0 || trailing > MAX_WAV_EXTRA_BYTES) issue('Tamanho incompatível com o áudio do WAV.');
});

export const mp3TrackSchema = z.object({
  ...trackBase,
  codec: z.literal('mp3'),
  sampleRate: z.union(MP3_SAMPLE_RATES.map((rate) => z.literal(rate)) as [z.ZodLiteral<44_100>, z.ZodLiteral<48_000>]),
  channels: z.union([z.literal(1), z.literal(2)]),
  sizeBytes: z.number().int().positive().max(CODEC_PROFILES.mp3.maxBytes),
}).strict().superRefine((track, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
  // MPEG audio frames excluding an Info/Xing/VBRI frame, times 1152. Priming and padding are not trimmed here.
  if (track.frames % MPEG_L3_SAMPLES_PER_FRAME !== 0 ||
      track.frames > track.sampleRate * MAX_UPLOAD_SECONDS + MAX_MP3_ALIGNMENT_FRAMES ||
      Math.abs(track.durationSeconds - track.frames / track.sampleRate) > 1e-8) {
    issue('Duração ou frames incompatíveis com o MP3.');
  }
  if (track.sizeBytes < (track.frames / MPEG_L3_SAMPLES_PER_FRAME) * mp3MinFrameBytes(track.sampleRate)) {
    issue('Tamanho incompatível com a quantidade de frames MPEG.');
  }
});

export const trackSchema = z.union([wavTrackSchema, mp3TrackSchema]);

export type WavTrack = z.infer<typeof wavTrackSchema>;
export type Mp3Track = z.infer<typeof mp3TrackSchema>;
export type Track = z.infer<typeof trackSchema>;

const trackNameKey = (name: string) => name.normalize('NFC').toLocaleLowerCase('pt-BR');

/** Optional link of a recording to a song of the same ministry; without a version it covers the whole song. */
export const linkedSongIdSchema = z.string().regex(/^(?!\.{1,2}$)(?!__.*__$)[^\x00-\x1F\x7F/\\?#&%<>]{1,150}$/);
export const linkedVersionIdSchema = z.string().regex(SAFE_VERSION_ID_REGEX);
export const songLinkSchema = z.object({
  songId: linkedSongIdSchema,
  versionId: linkedVersionIdSchema.optional(),
}).strict();
export type SongLinkInput = z.infer<typeof songLinkSchema>;

const versionNeedsSong = { message: 'A versão só pode ser informada junto com a música.', path: ['versionId'] };

export const uploadV3Schema = z.object({
  ...metadata,
  schemaVersion: z.literal(3),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
  confirmed: z.literal(true),
  stems: z.array(trackSchema).min(MIN_TRACKS).max(MAX_TRACKS).superRefine((tracks, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (tracks.some((track, index) => track.id !== TRACK_IDS[index])) issue('Os identificadores das faixas devem seguir a ordem t1, t2, …');
    if (new Set(tracks.map(({ name }) => trackNameKey(name))).size !== tracks.length) issue('Cada faixa precisa de um nome diferente.');
    if (new Set(tracks.map(({ codec }) => codec)).size !== 1) issue('Todas as faixas precisam ter o mesmo formato.');
    if (new Set(tracks.map(({ sampleRate }) => sampleRate)).size !== 1) issue('Todas as faixas precisam ter a mesma taxa de amostragem.');
    const lengths = tracks.map(({ frames }) => frames);
    if (Math.max(...lengths) - Math.min(...lengths) > Math.floor(MAX_TRACK_SKEW_SECONDS * tracks[0].sampleRate)) {
      issue('A duração das faixas difere mais do que o permitido.');
    }
  }),
  songId: linkedSongIdSchema.optional(),
  versionId: linkedVersionIdSchema.optional(),
}).strict().refine((input) => !input.versionId || input.songId !== undefined, versionNeedsSong);

export type UploadInputV3 = z.infer<typeof uploadV3Schema>;
export type AnyUploadInput = UploadInput | UploadInputV2 | UploadInputV3;

/** v1 body has no schemaVersion; v2 and v3 declare it. Any other value falls to v2 and is rejected (strict). */
export function selectUploadSchema(body: unknown): z.ZodType<AnyUploadInput> {
  const version = typeof body === 'object' && body !== null ? (body as { schemaVersion?: unknown }).schemaVersion : undefined;
  if (version === undefined) return uploadSchema;
  return version === 3 ? uploadV3Schema : uploadV2Schema;
}

/**
 * Fail-closed gate: a codec can be reserved only if the backend validates its bytes.
 * Returns the stems narrowed to the byte-validated v1 PCM shape.
 */
export function requirePublishableStems<T extends ManifestStem>(stems: T[]): T[] {
  for (const stem of stems) {
    if (!isPublishableCodec(stem.codec)) {
      throw new AppError(422, 'Este codec de áudio ainda não está habilitado para publicação.', { code: 'AUDIO_CODEC_NOT_ENABLED' });
    }
  }
  return stems;
}

export const listSchema = z.object({
  q: z.string().trim().max(160).default(''),
  limit: z.string().regex(/^\d{1,2}$/).transform(Number).pipe(z.number().int().min(1).max(30)).optional(),
  cursor: z.string().regex(/^[A-Za-z0-9_-]{1,300}$/).optional(),
  songId: linkedSongIdSchema.optional(),
  versionId: linkedVersionIdSchema.optional(),
}).strict()
  .refine((input) => !input.versionId || input.songId !== undefined, versionNeedsSong)
  .refine((input) => !input.songId || input.q === '', { message: 'A busca por texto não combina com o filtro por música.', path: ['q'] });

export type StemManifest = z.infer<typeof stemSchema>;
export type StemId = z.infer<typeof canonicalStemIdSchema>;
/** A canonical stem id (v1/v2) or a positional track id (v3). */
export type AnyStemId = z.infer<typeof stemIdSchema>;
export type RecordingMetadata = z.infer<typeof metadataSchema>;
export type UploadInput = z.infer<typeof uploadSchema>;
export type ListInput = z.infer<typeof listSchema>;

export type UploadInputV2 = z.infer<typeof uploadV2Schema>;

export type ManifestStem = StemV2 | Track;

/**
 * Persisted manifests only ever hold byte-validated stems (see requirePublishableStems).
 * v1 holds six PCM stems and v2 six MP3 CBR 256 stems (both from the browser separation); v3 holds the 2 to 10 named
 * tracks of an imported multitrack, in the order the admin listed them.
 */
export interface AudioManifest {
  schemaVersion: 1 | 2 | 3;
  recordingId: string;
  recordingVersion: string;
  model: UploadInput['model'];
  stems: ManifestStem[];
}
