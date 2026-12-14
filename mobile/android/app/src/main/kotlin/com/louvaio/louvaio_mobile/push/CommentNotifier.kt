package com.louvaio.louvaio_mobile.push

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import com.louvaio.louvaio_mobile.MainActivity
import com.louvaio.louvaio_mobile.R
import org.json.JSONObject

/** Draws one notification per schedule, stacking its latest comments as a conversation. */
object CommentNotifier {
    /** Same channel as every other LouvAIO notification (see push_notification_service.dart). */
    private const val CHANNEL_ID = "louvaio_notifications"
    private const val ID = 0

    const val TAP_ACTION = "com.louvaio.louvaio_mobile.PUSH_TAP"
    const val TAP_EXTRA = "louvaio_push"

    fun show(context: Context, push: CommentPush) {
        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled()) return
        manager.createNotificationChannel(
            NotificationChannelCompat.Builder(CHANNEL_ID, NotificationManagerCompat.IMPORTANCE_HIGH)
                .setName("LouvAIO Notificações")
                .setDescription("Notificações de escalas, comentários e avisos do ministério")
                .build(),
        )

        val current = current(context, push.tag)
        val shown = current?.messages.orEmpty().map {
            CommentLine(it.person?.name?.toString().orEmpty(), it.text?.toString().orEmpty(), it.timestamp)
        }
        val lines = CommentConversation.merge(shown, push.line)
        // The title follows the newest comment, even when an older one arrives after it.
        val newest = shown.maxOfOrNull { it.sentAt } ?: 0L
        val title = if (push.line.sentAt >= newest) push.title else current?.conversationTitle?.toString() ?: push.title

        val style = NotificationCompat.MessagingStyle(Person.Builder().setName("Você").build())
            .setConversationTitle(title)
            .setGroupConversation(true)
        for (line in lines) {
            style.addMessage(line.text, line.sentAt, Person.Builder().setName(line.sender).build())
        }

        val open = Intent(context, MainActivity::class.java)
            .setAction(TAP_ACTION)
            .putExtra(TAP_EXTRA, JSONObject(push.tap).toString())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val tap = PendingIntent.getActivity(
            context,
            push.tag.hashCode(),
            open,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        // What a locked screen shows when the device hides sensitive content: no comment text.
        val public = base(context)
            .setContentTitle(title)
            .setContentText("Novo comentário")
            .build()

        manager.notify(
            push.tag,
            ID,
            base(context)
                .setStyle(style)
                .setContentTitle(title)
                .setContentText(lines.last().text)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setPublicVersion(public)
                .setContentIntent(tap)
                .setAutoCancel(true)
                .build(),
        )
    }

    private fun base(context: Context) = NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(R.drawable.ic_stat_louvaio)
        .setCategory(NotificationCompat.CATEGORY_MESSAGE)
        .setPriority(NotificationCompat.PRIORITY_HIGH)

    /** The conversation still on screen; once dismissed, the next one starts empty. */
    private fun current(context: Context, tag: String): NotificationCompat.MessagingStyle? =
        // Listing can throw on some devices; then the notification just starts over.
        runCatching {
            context.getSystemService(NotificationManager::class.java)
                ?.activeNotifications
                ?.firstOrNull { it.tag == tag && it.id == ID }
                ?.let { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it.notification) }
        }.getOrNull()
}
