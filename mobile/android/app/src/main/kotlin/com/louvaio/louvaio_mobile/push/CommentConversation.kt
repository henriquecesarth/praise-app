package com.louvaio.louvaio_mobile.push

/** One comment inside a schedule's notification. */
data class CommentLine(val sender: String, val text: String, val sentAt: Long)

/** A comment push as the server sends it, data only. */
data class CommentPush(
    val tag: String,
    val title: String,
    val line: CommentLine,
    /** Routing identifiers for the tap. */
    val tap: Map<String, String>,
)

object CommentConversation {
    const val MAX_LINES = 6
    private val TAP_KEYS = listOf("type", "ministryId", "resourceId", "notificationId")

    /** Null for every message that is not a comment to be drawn by the app. */
    fun parse(data: Map<String, String>): CommentPush? {
        if (data["type"] != "schedule_comment" || data["format"] != "chat") return null
        val tag = data["tag"]?.takeIf { it.isNotBlank() } ?: return null
        val title = data["title"]?.takeIf { it.isNotBlank() } ?: return null
        val body = data["body"] ?: return null
        val sender = data["sender"]?.takeIf { it.isNotBlank() } ?: "Um integrante"
        return CommentPush(
            tag = tag,
            title = title,
            line = CommentLine(sender, body, data["sentAt"]?.toLongOrNull() ?: 0L),
            tap = TAP_KEYS.mapNotNull { key -> data[key]?.let { key to it } }.toMap(),
        )
    }

    /** Oldest first, without repeating a redelivered comment, keeping the last [MAX_LINES]. */
    fun merge(shown: List<CommentLine>, incoming: CommentLine): List<CommentLine> =
        (shown + incoming).distinct().sortedBy { it.sentAt }.takeLast(MAX_LINES)
}
