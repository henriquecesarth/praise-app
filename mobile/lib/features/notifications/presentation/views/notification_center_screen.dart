import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';
import 'notification_preferences_screen.dart';
import '../../../../core/utils/date_utils.dart';
import '../../../push_notifications/domain/push_notification_payload.dart';
import '../../../push_notifications/presentation/controllers/push_notification_providers.dart';
import '../../domain/user_notification.dart';
import '../controllers/notification_providers.dart';
import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../../../app/theme/app_theme.dart';

/// Notification Center screen for LouvAIO Mobile.
///
/// Features:
/// - List of notifications, newest first.
/// - Unread indicators and visual differentiation.
/// - "Marcar todas como lidas" action.
/// - Interactive tap handling: marks as read and routes safely via [NotificationRouter].
/// - Four explicit states: Loading, Error with retry, Empty, and Content.
/// - Pull-to-refresh and pagination.
class NotificationCenterScreen extends ConsumerWidget {
  const NotificationCenterScreen({super.key});

  static Future<void> show(BuildContext context) {
    return Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => const NotificationCenterScreen(),
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(notificationListProvider);
    final notifier = ref.read(notificationListProvider.notifier);
    final theme = Theme.of(context);

    final unreadCount = state.items.where((n) => !n.isRead).length;

    return Scaffold(
      appBar: serenoAppBar(
        context,
        title: 'Notificações',
        actions: [
          if (state.items.isNotEmpty)
            TextButton.icon(
              onPressed: unreadCount > 0 ? () => notifier.markAllAsRead() : null,
              icon: const Icon(Icons.done_all, size: 18),
              label: const Text('Marcar lidas'),
            ),
          IconButton(
            key: const ValueKey('notification_preferences_button'),
            tooltip: 'Preferências de avisos',
            icon: const Icon(Icons.tune),
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const NotificationPreferencesScreen(),
              ),
            ),
          ),
        ],
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 900),
          child: Column(
            children: [
              if (ref.watch(pushPermissionProvider).valueOrNull == false)
                const _PermissionInvite(),
              Expanded(
                child: _buildBody(context, ref, state, notifier, theme),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildBody(
    BuildContext context,
    WidgetRef ref,
    dynamic state,
    dynamic notifier,
    ThemeData theme,
  ) {
    if (state.isLoading) {
      return const Center(child: CircularProgressIndicator());
    }

    if (state.hasError) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24.0),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                Icons.error_outline_rounded,
                size: 56,
                color: theme.colorScheme.error,
              ),
              const SizedBox(height: 16),
              Text(
                state.errorMessage ?? 'Erro ao carregar notificações.',
                style: theme.textTheme.titleMedium,
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 24),
              FilledButton.icon(
                onPressed: () => notifier.loadInitial(),
                icon: const Icon(Icons.refresh),
                label: const Text('Tentar novamente'),
              ),
            ],
          ),
        ),
      );
    }

    if (state.isEmpty) {
      return RefreshIndicator(
        onRefresh: () => notifier.refresh(),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            SizedBox(
              height: MediaQuery.sizeOf(context).height * 0.6,
              child: Center(
                child: Padding(
                  padding: const EdgeInsets.all(32.0),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(
                        Icons.notifications_none_rounded,
                        size: 64,
                        color: SerenoTones.of(context).muted,
                      ),
                      const SizedBox(height: 16),
                      Text(
                        'Nenhuma notificação por aqui ainda.',
                        style: theme.textTheme.titleMedium?.copyWith(
                          color: SerenoTones.of(context).muted,
                        ),
                        textAlign: TextAlign.center,
                      ),
                      // A page can come back empty and still have older items.
                      if (state.hasMore) ...[
                        const SizedBox(height: 16),
                        OutlinedButton(
                          onPressed: state.isLoadingMore
                              ? null
                              : () => notifier.loadMore(),
                          child: const Text('Carregar mais antigas'),
                        ),
                        if (state.hasLoadMoreError) ...[
                          const SizedBox(height: 8),
                          Text(
                            state.loadMoreErrorMessage!,
                            style: TextStyle(color: theme.colorScheme.error),
                          ),
                        ],
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () => notifier.refresh(),
      child: ListView.separated(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        itemCount: state.items.length + (state.hasMore || state.hasLoadMoreError ? 1 : 0),
        separatorBuilder: (_, __) => const SizedBox(height: 8),
        itemBuilder: (ctx, index) {
          if (index == state.items.length) {
            if (state.isLoadingMore) {
              return const Padding(
                padding: EdgeInsets.symmetric(vertical: 16.0),
                child: Center(child: CircularProgressIndicator()),
              );
            }
            if (state.hasLoadMoreError) {
              return Padding(
                padding: const EdgeInsets.symmetric(vertical: 16.0, horizontal: 24.0),
                child: Column(
                  children: [
                    Text(
                      state.loadMoreErrorMessage ?? 'Erro ao carregar mais notificações.',
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: theme.colorScheme.error,
                      ),
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 8),
                    OutlinedButton.icon(
                      onPressed: () => notifier.loadMore(),
                      icon: const Icon(Icons.refresh, size: 18),
                      label: const Text('Tentar novamente'),
                    ),
                  ],
                ),
              );
            }
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 16.0, horizontal: 24.0),
              child: Center(
                child: OutlinedButton(
                  onPressed: () => notifier.loadMore(),
                  child: const Text('Carregar mais antigas'),
                ),
              ),
            );
          }

          final item = state.items[index] as UserNotification;
          return _NotificationTile(
            notification: item,
            onTap: () async {
              // 1. Mark as read
              if (!item.isRead) {
                await notifier.markAsRead(item.id);
              }

              // 2. Map and navigate via NotificationRouter
              if (ctx.mounted) {
                final payload = PushNotificationPayload.fromMap({
                  // Extra routing ids (a song and its version) travel in data.
                  ...item.data,
                  'type': item.type.toTypeString(),
                  'ministryId': item.ministryId,
                  'resourceId': item.resourceId,
                  'notificationId': item.id,
                  'title': item.title,
                  'body': item.body,
                });

                ref.read(notificationRouterProvider).handlePayload(payload, ctx);
              }
            },
          );
        },
      ),
    );
  }
}

Future<void> _openVideo(BuildContext context, Uri url) async {
  var opened = false;
  try {
    opened = await launchUrl(url, mode: LaunchMode.externalApplication);
  } catch (_) {}
  if (!opened && context.mounted) {
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Não foi possível abrir o vídeo.')),
    );
  }
}

/// Shown only while the device blocks notifications; the list works without it.
class _PermissionInvite extends ConsumerWidget {
  const _PermissionInvite();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
      child: Material(
        color: SerenoTones.of(context).card,
        borderRadius: BorderRadius.circular(AppShape.list),
        child: ListTile(
          leading: const Icon(Icons.notifications_off_outlined),
          title: const Text('Avisos desligados neste aparelho'),
          subtitle: const Text('Ative para saber de escalas e estudos na hora.'),
          trailing: TextButton(
            key: const ValueKey('notification_permission_button'),
            onPressed: () async {
              // A second tap while the system dialog is open would read as "denied".
              if (ref.read(pushNotificationNotifierProvider).isLoading) return;
              final granted = await ref
                  .read(pushNotificationNotifierProvider.notifier)
                  .requestPermission();
              if (!context.mounted) return;
              ref.invalidate(pushPermissionProvider);
              if (!granted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(
                    content: Text(
                        'Ative nas configurações do Android, em Notificações.'),
                  ),
                );
              }
            },
            child: const Text('Ativar'),
          ),
        ),
      ),
    );
  }
}

class _NotificationTile extends StatelessWidget {
  final UserNotification notification;
  final VoidCallback onTap;

  const _NotificationTile({
    required this.notification,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isUnread = !notification.isRead;

    IconData icon;
    Color iconColor;

    switch (notification.type) {
      case UserNotificationType.scheduleAssigned:
      case UserNotificationType.scheduleUpdated:
        icon = Icons.calendar_today_rounded;
        iconColor = theme.colorScheme.onSurface;
        break;
      case UserNotificationType.scheduleComment:
        icon = Icons.chat_bubble_outline_rounded;
        iconColor = theme.colorScheme.onSurface;
        break;
      case UserNotificationType.announcement:
        icon = Icons.campaign_outlined;
        iconColor = SerenoTones.of(context).accentText;
        break;
      case UserNotificationType.scheduleCancelled:
        icon = Icons.event_busy_outlined;
        iconColor = theme.colorScheme.onSurface;
        break;
      case UserNotificationType.prepEvent:
        icon = Icons.event_note_outlined;
        iconColor = theme.colorScheme.onSurface;
        break;
      case UserNotificationType.studyPublished:
        icon = Icons.menu_book_outlined;
        iconColor = theme.colorScheme.onSurface;
        break;
      case UserNotificationType.studyReminder:
        icon = Icons.music_note_outlined;
        iconColor = theme.colorScheme.onSurface;
        break;
      case UserNotificationType.unknown:
        icon = Icons.notifications_outlined;
        iconColor = theme.colorScheme.onSurface;
        break;
    }

    final formattedDate = AppDateUtils.formatAnnouncementDate(notification.createdAt);

    final tones = SerenoTones.of(context);

    // Unread notifications stand on a card; read ones sit on the page.
    return Material(
      color: isUnread ? tones.card : Colors.transparent,
      borderRadius: BorderRadius.circular(AppShape.list),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        constraints: const BoxConstraints(minHeight: 56), // Touch target >= 44px
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            CircleAvatar(
              radius: 20,
              backgroundColor: tones.surface2,
              child: Icon(icon, size: 20, color: iconColor),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          notification.title,
                          style: TextStyle(
                            fontWeight: isUnread ? FontWeight.bold : FontWeight.w500,
                            fontSize: 15,
                            color: theme.colorScheme.onSurface,
                          ),
                        ),
                      ),
                      if (isUnread) ...[
                        const SizedBox(width: 8),
                        Container(
                          width: 8,
                          height: 8,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: tones.accent,
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    notification.body,
                    style: TextStyle(
                      fontSize: 13,
                      color: isUnread
                          ? theme.colorScheme.onSurface
                          : tones.muted,
                      height: 1.3,
                    ),
                  ),
                  if (notification.videoUrl != null)
                    TextButton.icon(
                      key: ValueKey('notification_video_${notification.id}'),
                      icon: const Icon(Icons.play_circle_outline, size: 18),
                      label: const Text('Ouvir no YouTube'),
                      onPressed: () => _openVideo(context, notification.videoUrl!),
                    ),
                  if (formattedDate.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text(
                      formattedDate,
                      style: TextStyle(
                        fontSize: 11,
                        color: tones.muted,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
      ),
    );
  }
}
