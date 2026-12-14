package com.louvaio.louvaio_mobile.push

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CommentConversationTest {
    private val data = mapOf(
        "type" to "schedule_comment",
        "format" to "chat",
        "tag" to "schedule_comment:s1",
        "title" to "Ana · Escala de 20/12/2026",
        "body" to "Chego às 18h",
        "sender" to "Ana",
        "sentAt" to "1000",
        "ministryId" to "m1",
        "resourceId" to "s1",
        "notificationId" to "n1",
    )

    @Test
    fun readsACommentPush() {
        val push = CommentConversation.parse(data)!!
        assertEquals("schedule_comment:s1", push.tag)
        assertEquals("Ana · Escala de 20/12/2026", push.title)
        assertEquals(CommentLine("Ana", "Chego às 18h", 1000L), push.line)
        assertEquals(
            mapOf("type" to "schedule_comment", "ministryId" to "m1", "resourceId" to "s1", "notificationId" to "n1"),
            push.tap,
        )
    }

    @Test
    fun leavesEveryOtherMessageToThePlugin() {
        assertNull(CommentConversation.parse(data + ("type" to "announcement")))
        assertNull(CommentConversation.parse(data - "format"))
        assertNull(CommentConversation.parse(data - "tag"))
    }

    @Test
    fun stacksInOrderWithoutRepeating() {
        val first = CommentLine("Ana", "a", 1)
        val second = CommentLine("Bia", "b", 2)
        assertEquals(listOf(first, second), CommentConversation.merge(listOf(second), first))
        assertEquals(listOf(first, second), CommentConversation.merge(listOf(first, second), second))
    }

    @Test
    fun keepsOnlyTheLatest() {
        val lines = (1L..CommentConversation.MAX_LINES).map { CommentLine("Ana", "$it", it) }
        val merged = CommentConversation.merge(lines, CommentLine("Bia", "novo", 100))
        assertEquals(CommentConversation.MAX_LINES, merged.size)
        assertEquals("2", merged.first().text)
        assertEquals("novo", merged.last().text)
    }
}
