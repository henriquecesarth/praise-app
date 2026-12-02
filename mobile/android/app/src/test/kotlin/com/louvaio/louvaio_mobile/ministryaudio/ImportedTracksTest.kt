package com.louvaio.louvaio_mobile.ministryaudio

import com.louvaio.louvaio_mobile.vocal.CallbackDispatcher
import java.io.File
import java.security.MessageDigest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ImportedTracksTest {
    @get:Rule
    val tmp = TemporaryFolder()

    private val rate = 8000

    /** A canonical WAV with a LIST chunk before the audio, as exporters write it; the audio starts at byte 56. */
    private fun wavWithList(frames: Int, value: Int): ByteArray {
        val plain = Wav.build(rate, frames) { value }
        val list = byteArrayOf('L'.code.toByte(), 'I'.code.toByte(), 'S'.code.toByte(), 'T'.code.toByte(), 4, 0, 0, 0, 1, 2, 3, 4)
        val out = plain.copyOfRange(0, 36) + list + plain.copyOfRange(36, plain.size)
        val riff = out.size - 8
        for (i in 0..3) out[4 + i] = (riff shr (8 * i)).toByte()
        return out
    }

    private fun read(source: StemSource): ByteArray = ByteArray(source.sizeBytes.toInt()).also { source.readFully(0, it, 0, it.size) }

    @Test
    fun `a WAV track is seen as a canonical file of the longest length, completed with silence`() {
        val file = tmp.newFile("a.wav").apply { writeBytes(wavWithList(100, 7)) }
        val view = ImportedTracks.openWav(FileStemSource.open(file), ImportedTrack(TrackId.T1, 100, 56), rate, 120)
        assertEquals(WavHeader(rate, 120), WavV1.parse(view))
        assertArrayEquals(Wav.build(rate, 120) { if (it < 100) 7 else 0 }, read(view))
        // Reads that straddle the header, the audio and the silence.
        val middle = ByteArray(16)
        view.readFully(44 + 99 * 4L, middle, 0, 8)
        assertEquals(listOf<Byte>(7, 0, 7, 0, 0, 0, 0, 0), middle.take(8))
        view.close()
    }

    @Test
    fun `a WAV track that does not match the manifest is refused`() {
        val file = tmp.newFile("a.wav").apply { writeBytes(wavWithList(100, 7)) }
        for (track in listOf(ImportedTrack(TrackId.T1, 101, 56), ImportedTrack(TrackId.T1, 100, 44), ImportedTrack(TrackId.T1, 99, 56))) {
            val source = FileStemSource.open(file)
            assertTrue(runCatching { ImportedTracks.openWav(source, track, rate, 120) }.exceptionOrNull() is MinistryAudioException)
            source.close()
        }
    }

    private fun decoder(channels: Int, pcm: ByteArray, sampleRate: Int = rate) = object : Mp3PcmDecoder {
        override fun decode(file: File, onInfo: (Mp3StreamInfo) -> Unit, sink: PcmSink, cancelled: () -> Boolean) {
            onInfo(Mp3StreamInfo(sampleRate, channels, false, null, null, "fake"))
            var at = 0
            while (at < pcm.size) { // odd chunks split samples between writes
                val n = minOf(333, pcm.size - at)
                sink.write(pcm, at, n)
                at += n
            }
        }
    }

    @Test
    fun `a mono MP3 track is copied to both sides and padded to the longest length`() {
        val mono = ByteArray(5000 * 2) { (if (it % 2 == 0) 9 else 0).toByte() }
        val dest = File(tmp.root, "t1.wav")
        ImportedTracks.decodeMp3ToWav(tmp.newFile("in.mp3"), dest, ImportedTrack(TrackId.T1, 5000), rate, 6000, decoder(1, mono)) { false }
        assertArrayEquals(Wav.build(rate, 6000) { if (it < 5000) 9 else 0 }, dest.readBytes())
    }

    @Test
    fun `an MP3 track longer than the mix is cut and a divergent one is refused without leaving a file`() {
        val stereo = Wav.build(rate, 5000) { 3 }.copyOfRange(44, 44 + 5000 * 4)
        val dest = File(tmp.root, "t1.wav")
        ImportedTracks.decodeMp3ToWav(tmp.newFile("in.mp3"), dest, ImportedTrack(TrackId.T1, 5000), rate, 4000, decoder(2, stereo)) { false }
        assertEquals(44L + 4000 * 4, dest.length())
        for (bad in listOf(decoder(2, stereo, 16_000), decoder(2, stereo.copyOfRange(0, 100)))) {
            val failure = runCatching {
                ImportedTracks.decodeMp3ToWav(File(tmp.root, "in.mp3"), dest, ImportedTrack(TrackId.T1, 5000), rate, 6000, bad) { false }
            }.exceptionOrNull()
            assertTrue(failure is MinistryAudioException)
            assertFalse(dest.exists())
        }
    }

    // ------------------------------------------------------------------ through the bridge

    private fun namespace(domain: String, id: String) =
        MessageDigest.getInstance("SHA-256").digest((domain + id).toByteArray()).joinToString("") { "%02x".format(it) }

    private val recording = "b".repeat(64)

    private fun ministryRoot(filesDir: File) = File(
        filesDir,
        "ministry_audio_library/v1/users/${namespace("louvaio-ministry-audio-user-v1:", "u")}" +
            "/ministries/${namespace("louvaio-ministry-audio-ministry-v1:", "m")}",
    )

    private fun bridge(filesDir: File, mp3: Mp3Support? = null) = MinistryAudioBridge(
        filesDir,
        { },
        { listener ->
            MinistryAudioEngine(
                trackFactory = object : StereoTrackFactory {
                    override fun create(sampleRate: Int, bufferFrames: Int): StereoTrackHandle = FakeTrack()
                },
                arbiter = AudioOutputArbiter(),
                dispatcher = CallbackDispatcher { it() },
                listener = listener,
                chunkFrames = 64,
            )
        },
        mp3,
    )

    private fun args(codec: String, tracks: List<Map<String, Any?>>, frames: Int) = mapOf(
        "sessionId" to "session-0001", "userId" to "u", "ministryId" to "m", "recordingId" to recording,
        "sampleRate" to rate, "frames" to frames, "codec" to codec, "tracks" to tracks,
    )

    @Test
    fun `prepares 10 WAV tracks, controls each one and refuses ids outside the recording`() {
        val filesDir = tmp.newFolder("files")
        val dir = File(ministryRoot(filesDir), "recordings/$recording").apply { mkdirs() }
        val tracks = (1..10).map { n ->
            val frames = 2000 - n
            File(dir, "stem_t$n.wav").writeBytes(wavWithList(frames, n * 10))
            mapOf("id" to "t$n", "frames" to frames, "dataOffset" to 56)
        }
        val bridge = bridge(filesDir)
        try {
            val prepared = bridge.callBlocking("prepare", args("pcm_s16le", tracks, 1999))
            assertTrue(prepared.errorCode, prepared.isOk)
            assertEquals(1999L, prepared.value!!["frames"])
            val session = mapOf("sessionId" to "session-0001")
            assertTrue(bridge.callBlocking("setTrackSolo", session + mapOf("stem" to "t10", "enabled" to true)).isOk)
            for (unknown in listOf("t11", "vocals")) {
                val reply = bridge.callBlocking("setTrackGain", session + mapOf("stem" to unknown, "value" to 0.5))
                assertEquals(MinistryAudioException.INVALID_ARGUMENT, reply.errorCode)
            }
            val snapshot = bridge.callBlocking("snapshot", session).value!!
            assertEquals(List(9) { false } + true, snapshot["solo"])
            assertTrue(bridge.callBlocking("close", session).value!!["closed"] as Boolean)
        } finally {
            bridge.dispose()
        }
    }

    @Test
    fun `rejects malformed track lists`() {
        val bridge = bridge(tmp.newFolder("files"))
        try {
            val one = mapOf("id" to "t1", "frames" to 100, "dataOffset" to 44)
            val two = mapOf("id" to "t2", "frames" to 100, "dataOffset" to 44)
            val cases = listOf(
                args("pcm_s16le", listOf(one), 100),
                args("pcm_s16le", listOf(two, one), 100),
                args("pcm_s16le", listOf(one, two + ("dataOffset" to 45)), 100),
                args("pcm_s16le", listOf(one, two), 101),
                args("mp3_cbr256", listOf(one, two), 100),
            )
            for (case in cases) {
                assertEquals(MinistryAudioException.INVALID_ARGUMENT, bridge.callBlocking("prepare", case).errorCode)
            }
        } finally {
            bridge.dispose()
        }
    }

    @Test
    fun `decodes imported MP3 tracks to temporary files and removes them on close`() {
        val filesDir = tmp.newFolder("files")
        val dir = File(ministryRoot(filesDir), "recordings/$recording").apply { mkdirs() }
        val tracks = (1..2).map { n ->
            File(dir, "stem_t$n.mp3").writeBytes(byteArrayOf(1))
            mapOf("id" to "t$n", "frames" to 5000)
        }
        val pcm = Wav.build(rate, 5000) { 3 }.copyOfRange(44, 44 + 5000 * 4)
        val bridge = bridge(filesDir, Mp3Support(decoder(2, pcm), { error("imported tracks need no calibration") }))
        try {
            val prepared = bridge.callBlocking("prepare", args("mp3", tracks, 5000))
            assertTrue(prepared.errorCode, prepared.isOk)
            val temp = File(ministryRoot(filesDir), "${MinistryAudioBridge.TEMP_DIR}/session-0001")
            assertEquals(listOf("stem_t1.wav", "stem_t2.wav"), temp.list()!!.sorted())
            assertTrue(bridge.callBlocking("close", mapOf("sessionId" to "session-0001")).value!!["closed"] as Boolean)
            assertFalse(temp.exists())
        } finally {
            bridge.dispose()
        }
    }
}
