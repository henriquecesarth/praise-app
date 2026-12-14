package com.louvaio.louvaio_mobile.push

import com.google.firebase.messaging.RemoteMessage
import io.flutter.plugins.firebase.messaging.FlutterFirebaseMessagingService

/**
 * Replaces the plugin's service (see AndroidManifest.xml) so comment pushes are drawn natively, with
 * the app open, in the background or closed. Token refresh still goes through the parent.
 */
class LouvaioMessagingService : FlutterFirebaseMessagingService() {
    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        val comment = CommentConversation.parse(remoteMessage.data)
        if (comment != null) CommentNotifier.show(this, comment) else super.onMessageReceived(remoteMessage)
    }
}
