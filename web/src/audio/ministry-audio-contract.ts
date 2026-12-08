import type { CanonicalStemId } from './separation/demucs-onnx-separator';

export const MAX_MINISTRY_AUDIO_SECONDS = 600;
export const MIN_MINISTRY_AUDIO_SAMPLE_RATE = 8000;
export const MAX_MINISTRY_AUDIO_SAMPLE_RATE = 48000;
export const MAX_MINISTRY_STEM_BYTES = 44 + MAX_MINISTRY_AUDIO_SECONDS * MAX_MINISTRY_AUDIO_SAMPLE_RATE * 4;

export interface MinistryAudioMetadata {
  title: string;
  artist: string;
  version: string;
}

export interface MinistryAudioModel {
  id: string;
  version: string;
}

export interface MinistryAudioStem {
  id: CanonicalStemId;
  codec: 'pcm_s16le';
  sampleRate: number;
  channels: 2;
  durationSeconds: number;
  frames: number;
  sizeBytes: number;
  sha256: string;
}

/**
 * Manifest schemaVersion 2 stem (planned codec, not playable or publishable yet).
 * Mirrors backend audio-codec.ts; shared fixtures keep both sides in sync.
 * alignment: encoderDelayFrames + frames + paddingFrames === mpegAudioFrames * 1152.
 */
export interface MinistryAudioMp3Stem {
  id: CanonicalStemId;
  codec: 'mp3_cbr256';
  sampleRate: 44100 | 48000;
  channels: 2;
  bitrateKbps: 256;
  durationSeconds: number;
  frames: number;
  sizeBytes: number;
  sha256: string;
  alignment: { encoderDelayFrames: number; paddingFrames: number; mpegAudioFrames: number; infoFrame: true };
}

/** Imported multitracks (manifest schemaVersion 3): 2 to 10 named tracks, published as sent. */
export const MIN_MINISTRY_TRACKS = 2;
export const MAX_MINISTRY_TRACKS = 10;
export const MAX_MINISTRY_TRACK_NAME_LENGTH = 40;
export const MAX_MINISTRY_TRACK_SKEW_SECONDS = 0.2;
export const MAX_MINISTRY_MP3_TRACK_BYTES = 32 * 1024 * 1024;
/** MP3 tracks count whole MPEG frames, so a 600 s song may declare up to four frames more. */
export const MINISTRY_MP3_EXTRA_FRAMES = 4 * 1152;
/** A WAV track may carry extra RIFF chunks around its audio, up to this many bytes on each side. */
export const MAX_MINISTRY_WAV_EXTRA_BYTES = 1024 * 1024;
export const MAX_MINISTRY_WAV_TRACK_BYTES = MAX_MINISTRY_AUDIO_SECONDS * MAX_MINISTRY_AUDIO_SAMPLE_RATE * 4 + 2 * MAX_MINISTRY_WAV_EXTRA_BYTES;

interface MinistryAudioTrackBase {
  /** Positional id: t1 is the first track the admin listed. */
  id: string;
  name: string;
  sampleRate: number;
  frames: number;
  durationSeconds: number;
  sizeBytes: number;
  sha256: string;
}

export interface MinistryAudioWavTrack extends MinistryAudioTrackBase {
  codec: 'pcm_s16le';
  channels: 2;
  dataOffset: number;
}

export interface MinistryAudioMp3Track extends MinistryAudioTrackBase {
  codec: 'mp3';
  channels: 1 | 2;
}

export type MinistryAudioTrack = MinistryAudioWavTrack | MinistryAudioMp3Track;

export type MinistryAudioManifestStem = MinistryAudioStem | MinistryAudioMp3Stem | MinistryAudioTrack;

export interface MinistryAudioRecord extends MinistryAudioMetadata {
  id: string;
  status: 'published' | 'archived';
  updatedAt: number;
}

export interface MinistryAudioPage {
  items: MinistryAudioRecord[];
  nextCursor: string | null;
}

export interface MinistryAudioUpload {
  id: string;
  status: 'uploading' | 'published' | 'archived' | 'expired';
  uploadedStemIds: string[];
  expiresAt: number;
  transfer?: 'direct';
}

export interface MinistryAudioUploadGrant {
  attempt: number;
  url: string;
  headers: Record<string, string>;
  expiresAt: number;
}

export interface MinistryAudioReservation extends MinistryAudioMetadata {
  idempotencyKey: string;
  confirmed: true;
  model: MinistryAudioModel;
  stems: MinistryAudioStem[];
}

/** Experimental (M22-S3): manifest schemaVersion 2 reservation with six MP3 stems. The server refuses it while the codec is not enabled. */
export interface MinistryAudioMp3Reservation extends MinistryAudioMetadata {
  schemaVersion: 2;
  idempotencyKey: string;
  confirmed: true;
  model: MinistryAudioModel;
  stems: MinistryAudioMp3Stem[];
}

export interface MinistryAudioTrackReservation extends MinistryAudioMetadata {
  schemaVersion: 3;
  idempotencyKey: string;
  confirmed: true;
  stems: MinistryAudioTrack[];
  /** Song of the same ministry; without a version the recording covers the whole song. */
  songId?: string;
  versionId?: string;
}

export interface MinistryAudioSongLink {
  songId: string | null;
  versionId: string | null;
}

export interface MinistryAudioPlaybackTrack {
  id: string;
  url: string;
  headers?: Record<string, string>;
}

export interface MinistryAudioPlayback {
  manifest: {
    schemaVersion: 1 | 2 | 3;
    recordingId: string;
    recordingVersion: string;
    model: MinistryAudioModel;
    stems: MinistryAudioManifestStem[];
  };
  tracks: MinistryAudioPlaybackTrack[];
  expiresAt: number;
  transfer?: 'direct';
}

export interface MinistryAudioSongSummary {
  songId: string;
  /** Null when a multitrack covers the whole song. */
  versionId: string | null;
  title: string;
  artist: string;
  count: number;
}

export interface MinistryAudioSongList {
  items: MinistryAudioSongSummary[];
  truncated: boolean;
}
