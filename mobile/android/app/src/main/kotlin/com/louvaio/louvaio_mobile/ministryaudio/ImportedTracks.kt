package com.louvaio.louvaio_mobile.ministryaudio

import java.io.File
import java.io.IOException
import java.io.RandomAccessFile

/**
 * Imported multitracks (manifest schemaVersion 3). Tracks are published as the admin sent them and may differ in
 * length by a few milliseconds. The engine still sees one canonical WAV per track, all with the length of the longest:
 * a WAV track is viewed that way over the cached file, an MP3 track is decoded into such a file. Every track starts at
 * frame 0 and the missing end is silence.
 */
data class ImportedTrack(
    val id: TrackId,
    /** Frames the manifest declares for this track. */
    val frames: Long,
    /** First audio byte of a WAV track; unused for MP3. */
    val dataOffset: Long = 0,
)

object ImportedTracks {
    const val CODEC_WAV = "pcm_s16le"
    const val CODEC_MP3 = "mp3"
    const val MIN_TRACKS = 2
    const val MAX_TRACKS = 10

    /** Whole MPEG frames may declare this much more than the real audio, and a gapless decoder deliver this much less. */
    const val MP3_SLACK_FRAMES = Mp3Alignment.MAX_ALIGNMENT.toLong()
    const val MAX_WAV_EXTRA_BYTES = 1024L * 1024

    /** The canonical WAV of [totalFrames] frames that a cached WAV [track] stands for. */
    fun openWav(inner: StemSource, track: ImportedTrack, sampleRate: Int, totalFrames: Long): StemSource {
        val dataBytes = track.frames * WavV1.BYTES_PER_FRAME
        if (inner.sizeBytes < track.dataOffset + dataBytes) {
            throw MinistryAudioException(MinistryAudioException.WAV_TRUNCATED, "Arquivo de áudio truncado.")
        }
        // The file was verified when it was cached; this only refuses a manifest that does not describe it.
        val riff = ByteArray(12)
        inner.readFully(0, riff, 0, riff.size)
        val chunk = ByteArray(8)
        inner.readFully(track.dataOffset - chunk.size, chunk, 0, chunk.size)
        val declared = (7 downTo 4).fold(0L) { total, i -> (total shl 8) or (chunk[i].toLong() and 0xFF) }
        if (String(riff, 0, 4, Charsets.US_ASCII) != "RIFF" || String(riff, 8, 4, Charsets.US_ASCII) != "WAVE" ||
            String(chunk, 0, 4, Charsets.US_ASCII) != "data" || declared != dataBytes
        ) {
            throw MinistryAudioException(MinistryAudioException.WAV_INVALID_HEADER, "Cabeçalho WAV inválido.")
        }
        return PaddedWavSource(inner, track.dataOffset, dataBytes, WavHeader(sampleRate, totalFrames))
    }

    /**
     * Decodes one MP3 track into [dest], a canonical WAV of [totalFrames] frames (mono is copied to both sides). The
     * platform may or may not apply the gapless trimming of the file, so the decoded length is only required to be
     * within [MP3_SLACK_FRAMES] of the manifest. On any failure [dest] is deleted.
     */
    @Throws(MinistryAudioException::class)
    fun decodeMp3ToWav(
        source: File,
        dest: File,
        track: ImportedTrack,
        sampleRate: Int,
        totalFrames: Long,
        decoder: Mp3PcmDecoder,
        cancelled: () -> Boolean,
    ) {
        var ok = false
        try {
            RandomAccessFile(dest, "rw").use { raf ->
                raf.setLength(0)
                raf.write(WavHeader(sampleRate, totalFrames).toBytes())
                val stream = java.io.BufferedOutputStream(java.io.FileOutputStream(raf.fd), 1 shl 16)
                val capacity = totalFrames * WavV1.BYTES_PER_FRAME
                var channels = 0
                var delivered = 0L
                var written = 0L
                val stereo = ByteArray(8 * 1024)
                var half = -1 // first byte of a mono sample split between two writes
                fun emit(b: ByteArray, off: Int, len: Int) {
                    val n = minOf(len.toLong(), capacity - written).toInt()
                    if (n <= 0) return
                    try {
                        stream.write(b, off, n)
                    } catch (_: IOException) {
                        throw MinistryAudioException(MinistryAudioException.WRITE_FAILED, "Falha ao gravar o áudio temporário.")
                    }
                    written += n
                }
                decoder.decode(
                    source,
                    onInfo = { info ->
                        if (info.sampleRate != sampleRate || info.channels !in 1..2) {
                            throw MinistryAudioException(MinistryAudioException.MP3_UNSUPPORTED, "Formato MP3 diverge do manifesto.")
                        }
                        channels = info.channels
                    },
                    sink = PcmSink { b, off, len ->
                        delivered += len
                        if (channels == 2) {
                            emit(b, off, len)
                        } else {
                            var used = 0
                            for (i in off until off + len) {
                                val value = b[i].toInt() and 0xFF
                                if (half < 0) {
                                    half = value
                                    continue
                                }
                                stereo[used] = half.toByte()
                                stereo[used + 1] = value.toByte()
                                stereo[used + 2] = half.toByte()
                                stereo[used + 3] = value.toByte()
                                used += 4
                                half = -1
                                if (used == stereo.size) {
                                    emit(stereo, 0, used)
                                    used = 0
                                }
                            }
                            emit(stereo, 0, used)
                        }
                    },
                    cancelled = cancelled,
                )
                val frames = if (channels == 0) 0L else delivered / (channels * 2L)
                if (frames <= 0 || Math.abs(frames - track.frames) > MP3_SLACK_FRAMES) {
                    throw MinistryAudioException(MinistryAudioException.MP3_LENGTH_MISMATCH, "Duração decodificada diverge do manifesto.")
                }
                stream.flush()
                raf.setLength(WavV1.HEADER_BYTES + capacity) // the missing end is silence
                raf.fd.sync()
            }
            ok = true
        } catch (e: MinistryAudioException) {
            throw e
        } catch (_: IOException) {
            throw MinistryAudioException(MinistryAudioException.WRITE_FAILED, "Falha ao gravar o áudio temporário.")
        } finally {
            if (!ok) runCatching { dest.delete() }
        }
    }
}

private class PaddedWavSource(
    private val inner: StemSource,
    private val dataOffset: Long,
    private val dataBytes: Long,
    private val virtual: WavHeader,
) : StemSource {
    private val header = virtual.toBytes()
    override val sizeBytes: Long get() = virtual.sizeBytes

    override fun readAt(position: Long, dst: ByteArray, offset: Int, length: Int): Int {
        if (position < 0 || position >= sizeBytes || length <= 0) return -1
        val wanted = minOf(length.toLong(), sizeBytes - position).toInt()
        if (position < header.size) {
            val n = minOf(wanted, header.size - position.toInt())
            System.arraycopy(header, position.toInt(), dst, offset, n)
            return n
        }
        val at = position - header.size
        if (at >= dataBytes) {
            dst.fill(0, offset, offset + wanted)
            return wanted
        }
        return inner.readAt(dataOffset + at, dst, offset, minOf(wanted.toLong(), dataBytes - at).toInt())
    }

    override fun close() = inner.close()
}
