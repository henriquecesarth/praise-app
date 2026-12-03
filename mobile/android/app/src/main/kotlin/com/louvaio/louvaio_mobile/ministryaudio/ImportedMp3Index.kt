package com.louvaio.louvaio_mobile.ministryaudio

import java.io.File
import java.io.InputStream
import java.security.MessageDigest

/** How one MP3 stem maps onto the shared timeline of the mix. */
class Mp3StemLayout(
    /** MPEG audio frames of the stream (an Info/Xing/VBRI frame excluded). */
    val mpegFrames: Int,
    /** Raw decoder samples before the first sample of the mix (the encoder delay the file declares). */
    val skipFrames: Int,
    /** Mix frames this stem has audio for; the rest of the mix is silence. */
    val audioFrames: Long,
    val channels: Int,
    /** Byte where a window starting at the first audio frame is opened; 0 = start of the file. */
    val headOffset: Long,
)

class ImportedMp3(val index: Mp3StreamIndex, val layout: Mp3StemLayout)

/**
 * Structural validation and frame index of one MP3 track of an imported multitrack, run BEFORE any codec is opened. It
 * mirrors the server contract (backend `track-validators.ts`), which is permissive about the encoder: MPEG-1 Layer III,
 * 44.1/48 kHz, CBR or VBR, mono or stereo; ID3v2 and zero padding before the audio, a tag after it. Size, SHA-256 and the
 * frame count must be the ones of the manifest. One sequential pass over a small window; what is kept is one offset and
 * one digest per frame, so that every compressed frame later handed to a codec is checked against the validated one.
 *
 * The delay and padding trimmed from the decoded audio are the ones of the LAME-style tag, when the file has one. For
 * Lavf/Lavc files that is what the platform itself trims when it decodes the whole file (verified on a device by
 * `ImportedMp3DeviceTest`). Files written by the LAME program are not trimmed by the platform (see
 * [Mp3DecoderCalibration]), so only this path removes their delay; the full-decode fallback keeps it.
 */
object ImportedMp3Indexer {
    private const val SAMPLES = Mp3Alignment.SAMPLES_PER_FRAME
    private const val MAX_LEADING_PADDING = 64 * 1024
    private const val MAX_TRAILER_BYTES = 1024 * 1024
    private val BITRATES = intArrayOf(0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0)
    private val TAG_WRITERS = listOf("LAME", "Lavc", "Lavf")

    private fun invalid(why: String): Nothing =
        throw MinistryAudioException(MinistryAudioException.MP3_INVALID, "MP3 inválido: $why.")

    /** A look-ahead window over the stream; everything consumed goes into the digest of the whole file. */
    private class Window(private val input: InputStream) {
        val buffer = ByteArray(64 * 1024)
        var start = 0
        private var end = 0
        var position = 0L
            private set
        val digest: MessageDigest = MessageDigest.getInstance("SHA-256")

        val available: Int get() = end - start

        /** True when [n] bytes (at most the window size) can be looked at. */
        fun ensure(n: Int): Boolean {
            if (available >= n) return true
            System.arraycopy(buffer, start, buffer, 0, available)
            end -= start
            start = 0
            while (end < n) {
                val r = input.read(buffer, end, buffer.size - end)
                if (r < 0) return false
                end += r
            }
            return true
        }

        fun u8(i: Int) = buffer[start + i].toInt() and 0xFF

        fun text(i: Int, length: Int) = String(buffer, start + i, length, Charsets.ISO_8859_1)

        fun consume(n: Int) {
            digest.update(buffer, start, n)
            start += n
            position += n
        }

        /** Consumes up to [n] bytes, however long; returns how many were there. */
        fun skip(n: Long): Long {
            var left = n
            while (left > 0 && ensure(1)) {
                val step = minOf(left, available.toLong()).toInt()
                consume(step)
                left -= step
            }
            return n - left
        }
    }

    @Throws(MinistryAudioException::class)
    fun index(
        file: File,
        sampleRate: Int,
        /** Frames the manifest declares: MPEG audio frames × 1152. */
        frames: Long,
        expected: Mp3StemExpectation,
        cancelled: () -> Boolean = { false },
    ): ImportedMp3 {
        if (sampleRate != 44_100 && sampleRate != 48_000) invalid("taxa")
        if (frames <= 0 || frames % SAMPLES != 0L || frames > sampleRate.toLong() * WavV1.MAX_SECONDS + ImportedTracks.MP3_SLACK_FRAMES) {
            invalid("duração")
        }
        if (file.length() != expected.sizeBytes) invalid("tamanho")
        return try {
            file.inputStream().use { read(Window(it), sampleRate, (frames / SAMPLES).toInt(), expected, cancelled) }
        } catch (e: MinistryAudioException) {
            throw e
        } catch (_: java.io.IOException) {
            throw MinistryAudioException(MinistryAudioException.READ_FAILED, "Falha ao ler o áudio.")
        }
    }

    private fun read(
        w: Window,
        sampleRate: Int,
        count: Int,
        expected: Mp3StemExpectation,
        cancelled: () -> Boolean,
    ): ImportedMp3 {
        var padding = 0
        while (w.ensure(10)) {
            if (w.text(0, 3) == "ID3") {
                if ((6..9).any { w.u8(it) and 0x80 != 0 }) invalid("tag ID3v2")
                val footer = if (w.u8(5) and 0x10 != 0) 10 else 0
                val length = 10L + ((w.u8(6) shl 21) or (w.u8(7) shl 14) or (w.u8(8) shl 7) or w.u8(9)) + footer
                if (w.skip(length) != length) invalid("tag ID3v2 truncada")
            } else if (w.u8(0) == 0) {
                if (++padding > MAX_LEADING_PADDING) invalid("preenchimento antes do áudio")
                w.consume(1)
            } else {
                break
            }
        }

        val offsets = IntArray(count)
        val fingerprints = ByteArray(count * FINGERPRINT_BYTES)
        val frameDigest = MessageDigest.getInstance("SHA-256")
        val frame = ByteArray(MAX_FRAME_BYTES)
        var seen = 0
        var audio = 0
        var audioEnd = 0L
        var channels = 0
        var delay = 0
        var trim = 0
        var encoder = ""
        while (w.ensure(4)) {
            if (seen and 0xFF == 0 && cancelled()) {
                throw MinistryAudioException(MinistryAudioException.CANCELLED, "Preparação cancelada.")
            }
            val b1 = w.u8(1)
            if (w.u8(0) != 0xFF || b1 and 0xE0 != 0xE0) break
            if ((b1 shr 3) and 3 != 3 || (b1 shr 1) and 3 != 1) invalid("não é MPEG-1 Layer III")
            val b2 = w.u8(2)
            val bitrate = BITRATES[b2 shr 4]
            val rate = when ((b2 shr 2) and 3) {
                0 -> 44_100
                1 -> 48_000
                else -> 0
            }
            if (bitrate == 0) invalid("bitrate")
            if (rate != sampleRate) invalid("taxa")
            val own = if (w.u8(3) shr 6 == 3) 1 else 2
            if (channels != 0 && own != channels) invalid("canais")
            channels = own
            val length = 144 * bitrate * 1000 / rate + ((b2 shr 1) and 1)
            if (!w.ensure(length)) invalid("frame truncado")
            val side = if (own == 1) 17 else 32
            val tagAt = if (seen == 0) listOf(4 + side, 6 + side).firstOrNull { w.text(it, 4) == "Xing" || w.text(it, 4) == "Info" } else null
            if (seen == 0 && (tagAt != null || w.text(36, 4) == "VBRI")) {
                if (tagAt != null) {
                    val flags = w.u8(tagAt + 7)
                    var at = tagAt + 8
                    if (flags and 1 != 0) at += 4
                    if (flags and 2 != 0) at += 4
                    if (flags and 4 != 0) at += 100
                    if (flags and 8 != 0) at += 4
                    if (at + 24 <= length && TAG_WRITERS.any { w.text(at, 4) == it }) {
                        encoder = w.text(at, 9)
                        delay = (w.u8(at + 21) shl 4) or (w.u8(at + 22) shr 4)
                        trim = ((w.u8(at + 22) and 0x0F) shl 8) or w.u8(at + 23)
                    }
                }
            } else {
                if (audio >= count) invalid("contagem de frames")
                offsets[audio] = w.position.toInt()
                System.arraycopy(w.buffer, w.start, frame, 0, length)
                Mp3StreamIndexer.fingerprint(frameDigest, frame, length)
                    .copyInto(fingerprints, audio * FINGERPRINT_BYTES, 0, FINGERPRINT_BYTES)
                audio++
                audioEnd = w.position + length
            }
            w.consume(length)
            seen++
        }
        // Whatever follows the last frame: a tag or padding, already checked by the server and covered by the SHA-256.
        if (audio == 0) invalid("sem frames")
        if (w.available in 1..3 && w.u8(0) == 0xFF) invalid("frame truncado")
        w.skip(MAX_TRAILER_BYTES.toLong())
        if (w.ensure(1)) invalid("bytes demais após o áudio")
        if (audio != count) invalid("contagem de frames")
        if (w.position != expected.sizeBytes) invalid("tamanho")
        if (w.digest.digest().joinToString("") { "%02x".format(it) } != expected.sha256) invalid("SHA-256")
        val usable = audio.toLong() * SAMPLES - delay - trim
        if (delay + trim > ImportedTracks.MP3_SLACK_FRAMES || usable <= 0) {
            throw MinistryAudioException(MinistryAudioException.MP3_LENGTH_MISMATCH, "Duração decodificada diverge do manifesto.")
        }
        return ImportedMp3(
            Mp3StreamIndex(offsets, encoder, expected.sizeBytes, fingerprints, audioEnd),
            Mp3StemLayout(audio, delay, usable, channels, offsets[0].toLong()),
        )
    }

    /** Largest MPEG-1 Layer III frame: 320 kbps at 44.1 kHz, padded. */
    private const val MAX_FRAME_BYTES = 1045
}
