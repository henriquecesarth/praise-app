package com.louvaio.louvaio_mobile.ministryaudio

import java.io.ByteArrayOutputStream
import java.io.File
import java.security.MessageDigest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Imported multitracks played while they decode: the permissive frame index and the feed with one layout per track. */
class ImportedStreamingTest {
    @get:Rule
    val tmp = TemporaryFolder()

    private val rate = 44_100

    // ------------------------------------------------------------------ index

    /** One MPEG-1 Layer III frame at 44.1 kHz, filled with [fill]. */
    private fun frame(kbps: Int = 128, mono: Boolean = false, fill: Int = 0): ByteArray {
        val index = listOf(0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320).indexOf(kbps)
        val b = ByteArray(144 * kbps * 1000 / rate) { fill.toByte() }
        b[0] = 0xFF.toByte()
        b[1] = 0xFB.toByte()
        b[2] = (index shl 4).toByte()
        b[3] = (if (mono) 0xC0 else 0x00).toByte()
        return b
    }

    /** An Info frame with a LAME-style tag declaring [delay] and [padding]. */
    private fun info(delay: Int, padding: Int, writer: String = "LAME3.100"): ByteArray {
        val b = frame()
        b.fill(0, 4)
        "Info".toByteArray().copyInto(b, 36)
        // flags 0: no optional counters, the LAME block follows directly.
        writer.toByteArray().copyInto(b, 44)
        b[44 + 21] = (delay shr 4).toByte()
        b[44 + 22] = (((delay and 0x0F) shl 4) or (padding shr 8)).toByte()
        b[44 + 23] = padding.toByte()
        return b
    }

    private val id3v2 = "ID3".toByteArray() + byteArrayOf(4, 0, 0, 0, 0, 1, 0) + ByteArray(128)
    private val id3v1 = "TAG".toByteArray() + ByteArray(125)

    private fun join(vararg parts: ByteArray) = ByteArrayOutputStream().also { out -> parts.forEach { out.write(it) } }.toByteArray()

    private fun sha(b: ByteArray) = MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) }

    private fun file(bytes: ByteArray) = tmp.newFile().apply { writeBytes(bytes) }

    private fun index(bytes: ByteArray, audio: Int, expected: Mp3StemExpectation = Mp3StemExpectation(bytes.size.toLong(), sha(bytes))) =
        ImportedMp3Indexer.index(file(bytes), rate, audio * 1152L, expected)

    @Test
    fun `tags around a variable bitrate stream are skipped and the declared delay and padding are trimmed`() {
        val audio = (0 until 300).map { frame(if (it % 3 == 0) 320 else 96, fill = it and 0x7F) }
        val bytes = join(id3v2, info(576, 1000), *audio.toTypedArray(), id3v1)
        val result = index(bytes, 300)
        val head = id3v2.size + info(0, 0).size
        assertEquals(head.toLong(), result.layout.headOffset)
        assertEquals(576, result.layout.skipFrames)
        assertEquals(300 * 1152L - 576 - 1000, result.layout.audioFrames)
        assertEquals(2, result.layout.channels)
        assertEquals((bytes.size - id3v1.size).toLong(), result.index.audioEnd)
        assertEquals(head + audio[0].size, result.index.offsets[1])
        // The codec input is checked against these frames, up to the end of the audio and not of the file.
        val check = result.index.inputCheck(298)
        assertEquals(result.index.audioEnd, check.inputEnd)
        check.frame(audio[298], audio[298].size)
        check.frame(audio[299], audio[299].size)
        check.end()
    }

    @Test
    fun `a mono stream without a tag trims nothing`() {
        val bytes = join(*Array(20) { frame(mono = true, fill = it) })
        val result = index(bytes, 20)
        assertEquals(0, result.layout.skipFrames)
        assertEquals(20 * 1152L, result.layout.audioFrames)
        assertEquals(1, result.layout.channels)
        assertEquals(0L, result.layout.headOffset)
    }

    @Test
    fun `a tag from an unknown writer is not trusted for trimming`() {
        val bytes = join(info(576, 1000, writer = "XXXX9.999"), *Array(20) { frame() })
        assertEquals(0, index(bytes, 20).layout.skipFrames)
    }

    @Test
    fun `anything that differs from the manifest is refused`() {
        val good = join(*Array(20) { frame(fill = it) })
        val size = good.size.toLong()
        val cases = mapOf(
            "sha" to { index(good, 20, Mp3StemExpectation(size, "0".repeat(64))) },
            "size" to { index(good, 20, Mp3StemExpectation(size + 1, sha(good))) },
            "more frames" to { index(good, 19) },
            "fewer frames" to { index(good, 21) },
            "truncated" to { index(good.copyOf(good.size - 7), 20) },
            "mixed channels" to { index(join(frame(), frame(mono = true)), 2) },
            "junk first" to { index(join(byteArrayOf(7, 7, 7, 7), good), 20) },
        )
        for ((label, run) in cases) {
            val error = runCatching { run() }.exceptionOrNull() as? MinistryAudioException
            assertEquals(label, MinistryAudioException.MP3_INVALID, error?.code)
        }
    }

    // ------------------------------------------------------------------- feed

    private class Track(val mpeg: Int, val skip: Int, val padding: Int, val channels: Int) {
        val audio: Long = mpeg * 1152L - skip - padding
    }

    private val tracks = listOf(Track(100, 576, 300, 2), Track(100, 0, 0, 1), Track(60, 576, 900, 2))
    private val total = 100 * 1152L

    private fun sample(stem: Int, raw: Long): Int = ((raw * (7 + stem) + stem * 997) % 4001).toInt() - 2000

    private fun compressed(stem: Int, k: Int) = byteArrayOf(stem.toByte(), (k shr 8).toByte(), k.toByte(), 0x55)

    private fun stems() = tracks.mapIndexed { i, t ->
        val digest = MessageDigest.getInstance("SHA-256")
        val prints = ByteArray(t.mpeg * FINGERPRINT_BYTES)
        for (k in 0 until t.mpeg) {
            Mp3StreamIndexer.fingerprint(digest, compressed(i, k), 4).copyInto(prints, k * FINGERPRINT_BYTES, 0, FINGERPRINT_BYTES)
        }
        val index = Mp3StreamIndex(IntArray(t.mpeg) { it * 4 + 1 }, "", t.mpeg * 4L + 1, prints)
        IncrementalStem(File("fake_$i.mp3"), index, Mp3StemLayout(t.mpeg, t.skip, t.audio, t.channels, 1L))
    }

    private val decoder = object : Mp3WindowDecoder {
        override fun decodeFrom(
            file: File,
            byteOffset: Long,
            input: Mp3InputCheck,
            onInfo: (Mp3StreamInfo) -> Unit,
            sink: PcmSink,
            cancelled: () -> Boolean,
        ) {
            val stem = file.name.removePrefix("fake_").removeSuffix(".mp3").toInt()
            val t = tracks[stem]
            val start = ((byteOffset - 1) / 4).toInt()
            onInfo(Mp3StreamInfo(rate, t.channels, false, null, null, "fake"))
            for (k in start until t.mpeg) input.frame(compressed(stem, k), 4)
            input.end()
            val frames = (t.mpeg - start) * 1152
            val out = ByteArray(frames * t.channels * 2)
            for (f in 0 until frames) {
                val v = sample(stem, start * 1152L + f)
                for (c in 0 until t.channels) {
                    val s = if (c == 0) v else -v
                    out[(f * t.channels + c) * 2] = s.toByte()
                    out[(f * t.channels + c) * 2 + 1] = (s shr 8).toByte()
                }
            }
            // Odd chunk sizes: a mono sample may be split between two writes.
            var at = 0
            while (at < out.size) {
                val n = minOf(4097, out.size - at)
                sink.write(out, at, n)
                at += n
            }
        }
    }

    private fun expected(stem: Int, from: Long): ByteArray {
        val t = tracks[stem]
        val out = ByteArray(((total - from) * 4).toInt())
        var f = from
        while (f < minOf(t.audio, total)) {
            val l = sample(stem, f + t.skip)
            val r = if (t.channels == 1) l else -l
            val at = ((f - from) * 4).toInt()
            out[at] = l.toByte()
            out[at + 1] = (l shr 8).toByte()
            out[at + 2] = r.toByte()
            out[at + 3] = (r shr 8).toByte()
            f++
        }
        return out
    }

    @Test
    fun `each track keeps its own trimming, mono is copied to both sides and the shorter one ends in silence`() {
        val feed = IncrementalPcmFeed(stems(), rate, total, null, decoder, "fake")
        try {
            // The middle, past the end of the short track, the last frame, the very end and back to the start.
            for (from in listOf(0L, 40_000L, 90_000L, total - 1, total, 0L)) {
                feed.position(from)
                assertTrue("verified from $from", waitUntil(3000) { feed.verified() })
                assertEquals(null, feed.failure())
                for (i in tracks.indices) {
                    val want = expected(i, from)
                    val got = ByteArray(want.size)
                    if (want.isNotEmpty()) feed.sources[i].readFully(WavV1.HEADER_BYTES + from * 4, got, 0, got.size)
                    assertArrayEquals("stem $i from $from", want, got)
                }
            }
        } finally {
            assertTrue(feed.close())
        }
    }
}
