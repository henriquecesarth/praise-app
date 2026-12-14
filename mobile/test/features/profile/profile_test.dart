import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:louvaio_mobile/app/environment/app_environment.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/core/errors/app_failure.dart';
import 'package:louvaio_mobile/core/http/api_client.dart';
import 'package:louvaio_mobile/core/logging/app_logger.dart';
import 'package:louvaio_mobile/features/auth/data/auth_repository.dart';
import 'package:louvaio_mobile/features/auth/domain/auth_user.dart';
import 'package:louvaio_mobile/features/auth/presentation/controllers/auth_controller.dart';
import 'package:louvaio_mobile/features/members/data/members_repository.dart';
import 'package:louvaio_mobile/features/members/presentation/controllers/members_controller.dart';
import 'package:louvaio_mobile/features/profile/data/profile_repository.dart';
import 'package:louvaio_mobile/features/profile/domain/photo_crop.dart';
import 'package:louvaio_mobile/features/profile/presentation/foreground_refresh.dart';
import 'package:louvaio_mobile/features/profile/presentation/person_avatar.dart';
import 'package:louvaio_mobile/features/profile/presentation/profile_providers.dart';
import 'package:louvaio_mobile/features/profile/presentation/profile_screen.dart';
import 'package:louvaio_mobile/features/schedules/domain/ministry_member.dart';
import 'package:louvaio_mobile/features/schedules/domain/schedule_participant.dart';
import 'package:mocktail/mocktail.dart';

class _MockAuthRepository extends Mock implements AuthRepository {}

class _MockProfileRepository extends Mock implements ProfileRepository {}

class _MockMembersRepository extends Mock implements MembersRepository {}

/// Answers each request with the next status and body, keeping what was sent.
class _Adapter implements HttpClientAdapter {
  final List<(int, Object?)> answers;
  final requests = <RequestOptions>[];
  final bodies = <List<int>>[];

  _Adapter(this.answers);

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    bodies.add([
      if (requestStream != null)
        ...await requestStream.expand((c) => c).toList(),
    ]);
    final (status, body) = answers.removeAt(0);
    return ResponseBody.fromBytes(
      body is List<int> ? body : utf8.encode(jsonEncode(body)),
      status,
      headers: {
        Headers.contentTypeHeader: [
          body is List<int> ? 'image/jpeg' : Headers.jsonContentType,
        ],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

ProfileRepository _repository(_Adapter adapter) {
  final dio = Dio(
    BaseOptions(
      baseUrl: 'https://api.test/api/v1',
      headers: {'Content-Type': 'application/json'},
    ),
  )..httpClientAdapter = adapter;
  return ProfileRepository(
    ApiClient(
      environment: const AppEnvironment(
        env: AppEnv.development,
        apiBaseUrl: 'https://api.test/api/v1',
      ),
      logger: const AppLogger(),
      customDio: dio,
    ),
  );
}

final _jpeg = img.encodeJpg(img.Image(width: 4, height: 4));

Future<ui.Image> _image(int width, int height) {
  final recorder = ui.PictureRecorder();
  ui.Canvas(recorder).drawRect(
    ui.Rect.fromLTWH(0, 0, width.toDouble(), height.toDouble()),
    ui.Paint()..color = const ui.Color(0xFF336699),
  );
  return recorder.endRecording().toImage(width, height);
}

void main() {
  group('photo', () {
    test('the square never leaves the picture', () {
      final start = cropSquare(1000, 600, zoom: 1, x: 0, y: 0);
      expect((start.side, start.left, start.top), (600.0, 0.0, 0.0));
      final end = cropSquare(1000, 600, zoom: 2, x: 5000, y: 5000);
      expect((end.side, end.left, end.top), (300.0, 700.0, 300.0));
      expect(cropSquare(1000, 600, zoom: 99, x: 500, y: 300).side, 150);
      expect(cropSquare(1000, 600, zoom: 0.1, x: 500, y: 300).side, 600);
    });

    testWidgets('is encoded as a square JPEG of at most 512 px without EXIF', (
      tester,
    ) async {
      await tester.runAsync(() async {
        final image = await _image(1600, 1200);
        final jpeg = await encodeCrop(
          image,
          cropSquare(1600, 1200, zoom: 1, x: 800, y: 600),
        );
        final decoded = img.decodeJpg(jpeg)!;
        expect((decoded.width, decoded.height), (512, 512));
        expect(decoded.exif.isEmpty, isTrue);
        expect(jpeg.length, lessThanOrEqualTo(photoMaxBytes));
        expect(
          decoded.getPixel(10, 10).b,
          greaterThan(decoded.getPixel(10, 10).r),
        );
        image.dispose();
      });
    });

    testWidgets('the camera orientation is applied', (tester) async {
      await tester.runAsync(() async {
        for (final width in [400, 3000]) {
          final sensor = img.Image(width: width, height: width ~/ 2);
          sensor.exif.imageIfd.orientation = 6; // held upright
          final image = await decodePhoto(img.encodeJpg(sensor));
          expect(image.height, greaterThan(image.width), reason: '$width');
          image.dispose();
        }
      });
    });

    testWidgets('a large picture is reduced while being decoded', (
      tester,
    ) async {
      await tester.runAsync(() async {
        final png = img.encodePng(img.Image(width: 3000, height: 1000));
        final image = await decodePhoto(png);
        expect(image.width, 2048);
        expect(image.height, closeTo(683, 1));
        image.dispose();
      });
    });
  });

  group('ProfileRepository', () {
    test(
      'writes only to the session account and sends the bytes as JPEG',
      () async {
        final adapter = _Adapter([
          (200, {'id': 'u', 'email': 'a@x.test', 'name': 'Ana Lima'}),
          (200, {'avatar_version': 'v2'}),
          (
            404,
            {
              'error': {'message': 'Foto não encontrada.'},
            },
          ),
          (200, <int>[1, 2, 3]),
          (
            503,
            {
              'error': {'message': 'Fotos indisponíveis.'},
            },
          ),
        ]);
        final repository = _repository(adapter);

        expect(await repository.updateName('  Ana Lima '), 'Ana Lima');
        expect(await repository.uploadAvatar(_jpeg), 'v2');
        expect(await repository.getMemberAvatar('m 1', 'x/y'), isNull);
        expect(await repository.getMyAvatar(), [1, 2, 3]);
        await expectLater(
          repository.removeAvatar(),
          throwsA(
            isA<AppFailure>().having(
              (f) => f.message,
              'message',
              'Fotos indisponíveis.',
            ),
          ),
        );

        expect(adapter.requests[0].method, 'PATCH');
        expect(adapter.requests[0].uri.path, '/api/v1/auth/me');
        expect(utf8.decode(adapter.bodies[0]), '{"name":"Ana Lima"}');
        expect(adapter.requests[1].contentType, 'image/jpeg');
        expect(adapter.bodies[1], _jpeg);
        expect(
          adapter.requests[2].uri.path,
          '/api/v1/ministries/m%201/members/x%2Fy/avatar',
        );
      },
    );
  });

  test('models keep the photo version and the web member id', () {
    expect(
      AuthUser.fromJson({'id': 'u', 'avatar_version': 'v'}).avatarVersion,
      'v',
    );
    expect(
      MinistryMember.fromJson(const {
        'id': 'm',
        'avatar_version': 'v',
      }).avatarVersion,
      'v',
    );
    final participant = ScheduleParticipant.fromJson({
      'id': 'u',
      'memberId': 'm',
      'name': 'Ana',
      'role': 'Voz',
    });
    expect(participant.copyWith(confirmed: true).toJson()['memberId'], 'm');
  });

  test('a refresh nobody asked for keeps the list and respects a load',
      () async {
    final members = _MockMembersRepository();
    when(() => members.getMembers('m1')).thenAnswer(
        (_) async => const [MinistryMember(id: 'a', name: 'Ana')]);
    when(() => members.getRoles('m1')).thenAnswer((_) async => const []);
    final notifier = MembersDirectoryNotifier(repository: members);
    final loading = notifier.loadForMinistry('m1');
    await notifier.refresh(silent: true);
    await loading;
    expect((notifier.state.isLoading, notifier.state.members.length), (false, 1));
    verify(() => members.getMembers('m1')).called(1);

    when(() => members.getMembers('m1'))
        .thenThrow(const AppFailure(message: 'Sem conexão.'));
    await notifier.refresh(silent: true);
    expect(notifier.state.error, isNull);
    expect(notifier.state.members, hasLength(1));
  });

  group('screens', () {
    late _MockAuthRepository auth;
    late _MockProfileRepository profile;

    setUp(() {
      auth = _MockAuthRepository();
      profile = _MockProfileRepository();
      when(
        () => auth.authStateChanges(),
      ).thenAnswer((_) => const Stream.empty());
      when(() => auth.getMe()).thenAnswer(
        (_) async => const AuthUser(id: 'u', email: 'ana@x.test', name: 'Ana'),
      );
      when(() => profile.getMyAvatar()).thenAnswer((_) async => _jpeg);
      when(
        () => profile.getMemberAvatar(any(), any()),
      ).thenAnswer((_) async => _jpeg);
    });

    Future<ProviderContainer> pump(
      WidgetTester tester,
      Widget home, {
      Uint8List? picked,
    }) async {
      final notifier = AuthNotifier(auth);
      final container = ProviderContainer(
        overrides: [
          authNotifierProvider.overrideWith((ref) => notifier),
          profileRepositoryProvider.overrideWithValue(profile),
          profilePhotoPickerProvider.overrideWithValue(() async => picked),
        ],
      );
      addTearDown(container.dispose);
      container.read(authNotifierProvider);
      await notifier.retryBootstrap();
      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(home: home),
        ),
      );
      await tester.pump();
      return container;
    }

    testWidgets('saving the name updates the signed-in user', (tester) async {
      when(() => profile.updateName(any())).thenAnswer((_) async => 'Ana Lima');
      final container = await pump(tester, const ProfileScreen());
      FilledButton save() => tester.widget<FilledButton>(
        find.byKey(const ValueKey('profile_save_name')),
      );
      expect(save().onPressed, isNull);

      await tester.enterText(
        find.byKey(const ValueKey('profile_name_field')),
        'Ana Lima',
      );
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('profile_save_name')));
      await tester.pumpAndSettle();

      verify(() => profile.updateName('Ana Lima')).called(1);
      expect(container.read(authNotifierProvider).user?.name, 'Ana Lima');
      expect(find.text('Nome atualizado.'), findsOneWidget);
    });

    testWidgets('a confirmed change never lands on another account', (
      tester,
    ) async {
      final container = await pump(tester, const SizedBox());
      container
          .read(authNotifierProvider.notifier)
          .applyProfile('someone-else', name: 'X', avatarVersion: 'v');
      expect(container.read(authNotifierProvider).user?.name, 'Ana');
      expect(container.read(authNotifierProvider).user?.avatarVersion, isNull);
    });

    testWidgets('chooses, crops, sends and removes the photo', (tester) async {
      registerFallbackValue(Uint8List(0));
      when(() => profile.uploadAvatar(any())).thenAnswer((_) async => 'v9');
      when(() => profile.removeAvatar()).thenAnswer((_) async {});
      final png = img.encodePng(img.Image(width: 40, height: 30));
      final container = await pump(tester, const ProfileScreen(), picked: png);

      // Decoding and encoding run outside the fake clock.
      Future<void> tapAndWait(Finder finder, Finder expected) async {
        await tester.tap(finder);
        for (var i = 0; i < 50 && expected.evaluate().isEmpty; i++) {
          await tester.runAsync(
            () => Future<void>.delayed(const Duration(milliseconds: 20)),
          );
          await tester.pump();
        }
      }

      await tapAndWait(
        find.byKey(const ValueKey('profile_choose_photo')),
        find.byKey(const ValueKey('photo_crop_area')),
      );
      await tester.drag(
        find.byKey(const ValueKey('photo_crop_area')),
        const Offset(-50, 0),
      );
      await tester.pump();
      await tapAndWait(
        find.text('Usar esta foto'),
        find.text('Foto atualizada.'),
      );

      final sent =
          verify(() => profile.uploadAvatar(captureAny())).captured.single
              as Uint8List;
      expect(img.decodeJpg(sent)!.width, 30);
      expect(container.read(authNotifierProvider).user?.avatarVersion, 'v9');

      await tester.tap(find.text('Remover foto'));
      await tester.pumpAndSettle();
      expect(container.read(authNotifierProvider).user?.avatarVersion, isNull);
      expect(find.text('Foto removida.'), findsOneWidget);
    });

    testWidgets('a portrait photo can be dragged vertically inside the page', (
      tester,
    ) async {
      registerFallbackValue(Uint8List(0));
      when(() => profile.uploadAvatar(any())).thenAnswer((_) async => 'v9');
      // Red on top, blue at the bottom.
      final portrait = img.Image(width: 40, height: 80);
      img.fillRect(
        portrait,
        x1: 0,
        y1: 0,
        x2: 39,
        y2: 39,
        color: img.ColorRgb8(255, 0, 0),
      );
      img.fillRect(
        portrait,
        x1: 0,
        y1: 40,
        x2: 39,
        y2: 79,
        color: img.ColorRgb8(0, 0, 255),
      );
      await pump(
        tester,
        const ProfileScreen(),
        picked: img.encodePng(portrait),
      );

      Future<void> tapAndWait(Finder finder, Finder expected) async {
        await tester.tap(finder);
        for (var i = 0; i < 50 && expected.evaluate().isEmpty; i++) {
          await tester.runAsync(
            () => Future<void>.delayed(const Duration(milliseconds: 20)),
          );
          await tester.pump();
        }
      }

      await tapAndWait(
        find.byKey(const ValueKey('profile_choose_photo')),
        find.byKey(const ValueKey('photo_crop_area')),
      );
      // Dragging the picture down reveals its top.
      await tester.drag(
        find.byKey(const ValueKey('photo_crop_area')),
        const Offset(0, 300),
      );
      await tester.pump();
      await tapAndWait(
        find.text('Usar esta foto'),
        find.text('Foto atualizada.'),
      );

      final sent =
          verify(() => profile.uploadAvatar(captureAny())).captured.single
              as Uint8List;
      final bottom = img.decodeJpg(sent)!.getPixel(20, 35);
      expect(bottom.r, greaterThan(bottom.b));
    });

    /// The app leaves the screen and comes back.
    Future<void> background(WidgetTester tester) async {
      for (final state in const [
        AppLifecycleState.inactive,
        AppLifecycleState.hidden,
        AppLifecycleState.paused,
        AppLifecycleState.hidden,
        AppLifecycleState.inactive,
        AppLifecycleState.resumed,
      ]) {
        tester.binding.handleAppLifecycleStateChanged(state);
      }
      await tester.pumpAndSettle();
    }

    testWidgets('coming back reads the name and the photos again', (
      tester,
    ) async {
      final container = await pump(
        tester,
        const ForegroundRefresh(
          child: PersonAvatar(
            ministryId: 'm1',
            memberId: 'u-old',
            probe: true,
            radius: 20,
            fallback: Text('AL'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      // Changed on the web meanwhile.
      when(() => auth.getMe()).thenAnswer(
        (_) async => const AuthUser(
          id: 'u',
          email: 'ana@x.test',
          name: 'Ana Lima',
          avatarVersion: 'v7',
        ),
      );

      await background(tester);

      final user = container.read(authNotifierProvider).user;
      expect((user?.name, user?.avatarVersion), ('Ana Lima', 'v7'));
      verify(() => profile.getMemberAvatar('m1', 'u-old')).called(2);
    });

    testWidgets('a failed or older answer keeps what is on screen', (
      tester,
    ) async {
      final container = await pump(
        tester,
        const ForegroundRefresh(child: SizedBox()),
      );
      final notifier = container.read(authNotifierProvider.notifier);

      when(
        () => auth.getMe(),
      ).thenThrow(const AppFailure(message: 'Sem conexão.'));
      await background(tester);
      expect(container.read(authNotifierProvider).isAuthenticated, isTrue);
      expect(container.read(authNotifierProvider).user?.name, 'Ana');

      final answer = Completer<AuthUser>();
      when(() => auth.getMe()).thenAnswer((_) => answer.future);
      final refresh = notifier.refreshProfile();
      notifier.applyProfile('u', avatarVersion: 'v2');
      answer.complete(
        const AuthUser(id: 'u', email: 'ana@x.test', name: 'Ana'),
      );
      await refresh;
      expect(container.read(authNotifierProvider).user?.avatarVersion, 'v2');
    });

    testWidgets('shows what the server answers', (tester) async {
      when(
        () => profile.updateName(any()),
      ).thenThrow(const AppFailure(message: 'Nome inválido.'));
      await pump(tester, const ProfileScreen());
      await tester.enterText(
        find.byKey(const ValueKey('profile_name_field')),
        'Ana @',
      );
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('profile_save_name')));
      await tester.pumpAndSettle();
      expect(find.text('Nome inválido.'), findsOneWidget);
    });

    testWidgets('asks for a member photo only when there is one', (
      tester,
    ) async {
      await pump(
        tester,
        const Column(
          children: [
            PersonAvatar(
              ministryId: 'm1',
              memberId: 'a',
              radius: 20,
              fallback: Text('AL'),
            ),
            PersonAvatar(
              ministryId: 'm1',
              memberId: 'b',
              version: 'v1',
              radius: 20,
              fallback: Text('BS'),
            ),
          ],
        ),
      );
      await tester.pump();

      expect(find.text('AL'), findsOneWidget);
      expect(find.byType(Image), findsOneWidget);
      verify(() => profile.getMemberAvatar('m1', 'b')).called(1);
      verifyNever(() => profile.getMemberAvatar('m1', 'a'));
    });
  });
}
