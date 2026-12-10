import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:louvaio_mobile/features/notifications/data/notification_preferences_repository.dart';
import 'package:louvaio_mobile/features/notifications/data/notification_repository.dart';
import 'package:louvaio_mobile/features/notifications/domain/user_notification.dart';
import 'package:louvaio_mobile/features/notifications/presentation/controllers/notification_providers.dart';
import 'package:louvaio_mobile/features/notifications/presentation/views/notification_center_screen.dart';
import 'package:louvaio_mobile/features/notifications/presentation/views/notification_preferences_screen.dart';
import 'package:louvaio_mobile/features/push_notifications/domain/push_notification_payload.dart';
import 'package:louvaio_mobile/features/push_notifications/presentation/controllers/push_notification_providers.dart';

class _Repo extends Mock implements NotificationRepository {}

class _Preferences extends Mock implements NotificationPreferencesRepository {}

UserNotification _item(Map<String, dynamic> data, {String type = 'study_reminder'}) =>
    UserNotification.fromMap({
      'id': 'n1',
      'ministry_id': 'm1',
      'type': type,
      'resource_id': 's1',
      'title': 'Lembrete de estudo',
      'body': 'Prepare as músicas',
      'data': data,
    });

void main() {
  test('cada tipo novo tem destino próprio e nada desconhecido vira escala', () {
    const expected = {
      'schedule_cancelled': PushNotificationType.scheduleCancelled,
      'prep_event': PushNotificationType.schedule,
      'study_published': PushNotificationType.study,
      'study_reminder': PushNotificationType.schedule,
      'qualquer_outro': PushNotificationType.unknown,
    };
    expected.forEach((type, destination) {
      expect(PushNotificationType.fromString(type), destination, reason: type);
      final listed = UserNotificationType.fromString(type);
      expect(PushNotificationType.fromString(listed.toTypeString()), destination,
          reason: type);
    });
  });

  test('a música do lembrete sobrevive ao toque no aviso local', () {
    final payload = PushNotificationPayload.fromMap(
        {'type': 'schedule', 'songId': 'song-1', 'versionId': 'v2'});
    final restored =
        PushNotificationPayload.fromJsonString(payload.toJsonString());

    expect(restored.songId, 'song-1');
    expect(restored.versionId, 'v2');
    expect(PushNotificationPayload.fromMap({'type': 'schedule', 'songId': '../x'}).songId,
        isNull);
  });

  test('só um endereço https do YouTube vira botão', () {
    expect(_item({'videoUrl': 'https://youtu.be/abc'}).videoUrl, isNotNull);
    for (final bad in [
      'http://youtu.be/abc',
      'https://youtube.com.evil.test/a',
      'intent://x',
      '',
    ]) {
      expect(_item({'videoUrl': bad}).videoUrl, isNull, reason: bad);
    }
  });

  group('telas', () {
    Widget app(Widget home, List<Override> overrides) => ProviderScope(
          overrides: overrides,
          child: MaterialApp(home: home),
        );

    _Repo repo(NotificationPageResult page) {
      final repository = _Repo();
      when(() => repository.getNotifications(limit: any(named: 'limit')))
          .thenAnswer((_) async => page);
      when(() => repository.getUnreadCount()).thenAnswer((_) async => 0);
      return repository;
    }

    testWidgets('convite só quando o aparelho bloqueia avisos', (tester) async {
      for (final (granted, matcher) in [
        (false, findsOneWidget),
        (true, findsNothing),
      ]) {
        await tester.pumpWidget(app(const NotificationCenterScreen(), [
          notificationRepositoryProvider.overrideWithValue(
              repo(const NotificationPageResult(items: []))),
          pushPermissionProvider.overrideWith((ref) async => granted),
        ]));
        await tester.pumpAndSettle();

        expect(find.byKey(const ValueKey('notification_permission_button')),
            matcher);
        await tester.pumpWidget(const SizedBox());
      }
    });

    testWidgets('página vazia com cursor ainda oferece as mais antigas',
        (tester) async {
      await tester.pumpWidget(app(const NotificationCenterScreen(), [
        notificationRepositoryProvider.overrideWithValue(
            repo(const NotificationPageResult(items: [], nextCursor: 'c1'))),
        pushPermissionProvider.overrideWith((ref) async => null),
      ]));
      await tester.pumpAndSettle();

      expect(find.text('Carregar mais antigas'), findsOneWidget);
    });

    testWidgets('lembrete com vídeo mostra o botão do YouTube', (tester) async {
      await tester.pumpWidget(app(const NotificationCenterScreen(), [
        notificationRepositoryProvider.overrideWithValue(repo(
            NotificationPageResult(
                items: [_item({'videoUrl': 'https://youtu.be/abc'})]))),
        pushPermissionProvider.overrideWith((ref) async => true),
      ]));
      await tester.pumpAndSettle();

      expect(find.text('Ouvir no YouTube'), findsOneWidget);
    });

    testWidgets('preferências: grava a escolha e desfaz quando falha',
        (tester) async {
      final preferences = _Preferences();
      when(preferences.load).thenAnswer((_) async => {'reminders': false});
      when(() => preferences.set('studies', false))
          .thenAnswer((_) async => {'studies': false});
      when(() => preferences.set('schedules', false))
          .thenThrow(Exception('x'));

      await tester.pumpWidget(app(const NotificationPreferencesScreen(), [
        notificationPreferencesRepositoryProvider
            .overrideWithValue(preferences),
      ]));
      await tester.pumpAndSettle();

      bool value(String key) => tester
          .widget<SwitchListTile>(
              find.byKey(ValueKey('notification_pref_$key')))
          .value;
      expect(value('reminders'), isFalse);
      expect(value('studies'), isTrue);

      await tester.tap(find.byKey(const ValueKey('notification_pref_studies')));
      await tester.pumpAndSettle();
      expect(value('studies'), isFalse);

      await tester.tap(find.byKey(const ValueKey('notification_pref_schedules')));
      await tester.pumpAndSettle();
      expect(value('schedules'), isTrue);
      expect(find.text('Não foi possível salvar.'), findsOneWidget);
    });
  });
}
