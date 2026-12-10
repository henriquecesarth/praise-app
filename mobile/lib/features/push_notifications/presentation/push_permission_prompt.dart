import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../app/providers.dart';
import '../../../core/storage/preferences_storage.dart';

/// How long after a first invite the second, and last, one may appear.
const pushInviteRepeatAfter = Duration(days: 3);

/// Whether to invite, given what was recorded as "times|last time shown".
@visibleForTesting
bool shouldInviteToPush(String? record, DateTime now) {
  final parts = (record ?? '').split('|');
  final times = int.tryParse(parts.first) ?? 0;
  if (times == 0) return true;
  final last = parts.length > 1 ? DateTime.tryParse(parts[1]) : null;
  return times == 1 &&
      last != null &&
      now.difference(last) >= pushInviteRepeatAfter;
}

/// Called right after someone confirms a schedule: if the device blocks
/// notifications, explains why they help and offers to turn them on.
///
/// Shown at most twice per account on this device. Never throws: the
/// confirmation it follows has already succeeded.
Future<void> offerPushAfterConfirmation(
  BuildContext context,
  WidgetRef ref, {
  DateTime Function() now = DateTime.now,
}) async {
  try {
    final userId = ref.read(authNotifierProvider).user?.id;
    if (userId == null) return;
    final storage = ref.read(preferencesStorageProvider);
    final record = storage.getNotificationInvite(userId);
    if (!shouldInviteToPush(record, now())) return;

    final granted =
        await ref.read(pushNotificationServiceProvider).hasPermission();
    // Null means unknown: do not spend an invite on it.
    if (granted != false || !context.mounted) return;
    if (ref.read(authNotifierProvider).user?.id != userId) return;

    // Recorded before showing, so dismissing it also counts.
    final times = int.tryParse((record ?? '').split('|').first) ?? 0;
    await storage.setNotificationInvite(
        userId, '${times + 1}|${now().toIso8601String()}');
    if (!context.mounted) return;

    final messenger = ScaffoldMessenger.of(context);
    final push = ref.read(pushNotificationNotifierProvider.notifier);
    final accepted = await showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      // Landscape and large fonts need more than the default height.
      isScrollControlled: true,
      builder: (sheet) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('Quer ser avisado?',
                  style: Theme.of(sheet).textTheme.titleLarge),
              const SizedBox(height: 8),
              const Text(
                'Presença confirmada. Ative as notificações para saber de '
                'mudanças na escala, ensaios e lembretes de estudo.',
              ),
              const SizedBox(height: 20),
              FilledButton(
                key: const ValueKey('push_invite_accept'),
                onPressed: () => Navigator.of(sheet).pop(true),
                child: const Text('Ativar notificações'),
              ),
              TextButton(
                key: const ValueKey('push_invite_decline'),
                onPressed: () => Navigator.of(sheet).pop(false),
                child: const Text('Agora não'),
              ),
            ],
          ),
        ),
      ),
    );
    if (accepted != true) return;
    if (!await push.requestPermission() && messenger.mounted) {
      messenger.showSnackBar(
        const SnackBar(
          content: Text('Ative nas configurações do Android, em Notificações.'),
        ),
      );
    }
  } catch (_) {
    // The invite is optional.
  }
}
