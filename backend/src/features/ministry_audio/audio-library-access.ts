/**
 * Per-ministry enablement of the audio library, granted by the platform (never by the ministry itself).
 * Stored on the ministry document as `audio_library`; absence or any malformed value means "not enabled".
 */
export interface AudioLibraryGrant {
  enabled: boolean;
  granted_by: string;
  granted_at: string;
  reason: string;
}

export function isAudioLibraryEnabled(ministry: { audio_library?: unknown } | null | undefined): boolean {
  const grant = ministry?.audio_library as Partial<AudioLibraryGrant> | undefined;
  return grant !== null && typeof grant === 'object' && grant.enabled === true;
}

/** What clients may see of a ministry: the boolean only, never who granted it or why. */
export function withPublicAudioLibrary<T extends { audio_library?: unknown }>(ministry: T): Omit<T, 'audio_library'> & { audio_library_enabled: boolean } {
  const { audio_library: _grant, ...rest } = ministry;
  return { ...rest, audio_library_enabled: isAudioLibraryEnabled(ministry) };
}
