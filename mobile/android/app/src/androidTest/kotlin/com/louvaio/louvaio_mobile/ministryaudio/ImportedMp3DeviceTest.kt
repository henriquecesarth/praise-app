package com.louvaio.louvaio_mobile.ministryaudio

import android.os.SystemClock
import android.util.Log
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import kotlin.math.abs
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * Imported multitracks played while they decode, on a real device: the production index, calibration, feed and platform
 * codecs against the production FULL decode of the same files, sample by sample, on one shared timeline. The mixer reads
 * every track at the same position, so identical samples per track is what keeps the tracks together.
 *
 * Sets are skipped when absent: <externalFilesDir>/m22g (output of backend/scripts/m22f-multitrack-fixtures.mjs: 8
 * tracks, clicks at every second) and <externalFilesDir>/m22gmix (other encodings, same manifest shape). Results are
 * logged under tag M22G.
 */
class ImportedMp3DeviceTest {
    private val tag = "M22G"
    private val inst = InstrumentationRegistry.getInstrumentation()
    private val ctx get() = inst.targetContext

    private class Source(val id: TrackId, val file: File, val frames: Long, val rate: Int, val expected: Mp3StemExpectation)

    private fun load(folder: String): List<Source>? {
        val dir = File(ctx.getExternalFilesDir(null), folder)
        val manifest = File(dir, "manifests.json")
        if (!manifest.exists()) return null
        val array = JSONArray(manifest.readText())
        return (0 until array.length()).map { i ->
            val t = array.getJSONObject(i)
            Source(
                TrackId.values()[i], File(dir, "t${i + 1}.mp3"), t.getLong("frames"), t.getInt("sampleRate"),
                Mp3StemExpectation(t.getLong("sizeBytes"), t.getString("sha256")),
            )
        }
    }

    @Test
    fun theClickTracksMatchTheFullDecodeSampleForSample() = compare("m22g", listOf(1, 300, 599))

    @Test
    fun otherEncodingsMatchTheFullDecodeSampleForSample() = compare("m22gmix", emptyList())

    private fun compare(folder: String, clicks: List<Int>) {
        val tracks = load(folder)
        assumeTrue("$folder not pushed", tracks != null)
        tracks!!
        val rate = tracks.first().rate
        val total = tracks.maxOf { it.frames }
        val work = File(ctx.cacheDir, "m22g-$folder").apply { deleteRecursively(); mkdirs() }
        val decoder = AndroidMp3PcmDecoder()
        var feed: IncrementalPcmFeed? = null
        val references = ArrayList<FileStemSource>()
        try {
            var started = SystemClock.elapsedRealtime()
            val indexed = tracks.map { ImportedMp3Indexer.index(it.file, it.rate, it.frames, it.expected) }
            val indexMs = SystemClock.elapsedRealtime() - started
            started = SystemClock.elapsedRealtime()
            val name = Mp3IncrementalCalibration(decoder, File(work, "calibration")) { ctx.assets.open(it) }.requireVerified { false }
            Log.i(tag, "$folder tracks=${tracks.size} rate=$rate frames=$total indexAloneMs=$indexMs calibrationMs=${SystemClock.elapsedRealtime() - started} codec=$name")
            indexed.forEachIndexed { i, t ->
                Log.i(tag, "$folder ${tracks[i].id.wireName} channels=${t.layout.channels} skip=${t.layout.skipFrames} audio=${t.layout.audioFrames} frames=${tracks[i].frames}")
            }
            for (t in tracks) {
                val wav = File(work, t.id.fileName)
                ImportedTracks.decodeMp3ToWav(t.file, wav, ImportedTrack(t.id, t.frames), rate, total, decoder) { false }
                references.add(FileStemSource.open(wav))
            }
            val stems = tracks.mapIndexed { i, t -> IncrementalStem(t.file, indexed[i].index, indexed[i].layout) }
            val own = IncrementalPcmFeed(stems, rate, total, null, decoder, name).also { feed = it }
            val shortest = indexed.minOf { it.layout.audioFrames }
            // The whole timeline, then seeks: unaligned, the middle, past the end of the shortest track and back.
            val windows = listOf(
                0L to total, (rate - 37L) to rate * 2L, total / 2 + 17 to rate * 2L,
                minOf(shortest + 100, total - 1) to rate.toLong(), total - rate * 2L to rate * 2L, 0L to rate.toLong(),
            )
            val chunk = 1024
            val got = ByteArray(chunk * 4)
            val want = ByteArray(chunk * 4)
            val onsets = HashMap<Pair<Int, Int>, Long>() // (second, track) -> first loud frame of the incremental output
            for ((from, length) in windows) {
                started = SystemClock.elapsedRealtime()
                own.position(from)
                var at = from
                val end = minOf(total, from + length)
                var waitedFirst = -1L
                while (at < end) {
                    val n = minOf(chunk.toLong(), end - at).toInt()
                    val deadline = SystemClock.elapsedRealtime() + 30_000
                    while (!own.isReady(at, n)) {
                        assertEquals(null, own.failure()?.code)
                        assertTrue("no progress at $at", SystemClock.elapsedRealtime() < deadline)
                        Thread.sleep(1)
                    }
                    if (waitedFirst < 0) waitedFirst = SystemClock.elapsedRealtime() - started
                    for (i in tracks.indices) {
                        own.sources[i].readFully(WavV1.HEADER_BYTES + at * 4, got, 0, n * 4)
                        references[i].readFully(WavV1.HEADER_BYTES + at * 4, want, 0, n * 4)
                        for (b in 0 until n * 4) {
                            if (got[b] != want[b]) {
                                throw AssertionError("$folder ${tracks[i].id.wireName} differs at frame ${at + b / 4} (window from $from)")
                            }
                        }
                        for (second in clicks) {
                            if (from != 0L || length != total || (second to i) in onsets) continue
                            for (f in 0 until n) {
                                val frame = at + f
                                if (frame < second * rate - rate / 2 || frame > second * rate + rate / 2) continue
                                val value = (got[f * 4 + 1].toInt() shl 8) or (got[f * 4].toInt() and 0xFF)
                                if (abs(value) > 1966) {
                                    onsets[second to i] = frame
                                    break
                                }
                            }
                        }
                    }
                    at += n
                    own.consumed(at)
                }
                if (end == total) {
                    val deadline = SystemClock.elapsedRealtime() + 30_000
                    while (!own.verified() && SystemClock.elapsedRealtime() < deadline) {
                        assertEquals(null, own.failure()?.code)
                        Thread.sleep(2)
                    }
                    assertTrue("end of stream not verified", own.verified())
                }
                Log.i(tag, "$folder window from=$from frames=${end - from} identical=true firstBlockMs=$waitedFirst totalMs=${SystemClock.elapsedRealtime() - started}")
            }
            for (second in clicks) {
                val frames = tracks.indices.mapNotNull { onsets[second to it] }
                assertEquals("click at $second s", tracks.size, frames.size)
                val spread = frames.max() - frames.min()
                Log.i(tag, "$folder click second=$second found=${frames.size} spreadSamples=$spread offset=${frames.min() - second.toLong() * rate}")
                assertTrue("tracks apart by $spread samples", spread <= 1)
            }
        } finally {
            assertTrue(feed?.close() ?: true)
            references.forEach { it.close() }
            work.deleteRecursively()
        }
    }
}
