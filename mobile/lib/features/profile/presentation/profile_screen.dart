import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/errors/app_failure.dart';
import '../../schedules/presentation/controllers/schedule_overview_providers.dart';
import '../../schedules/presentation/widgets/sereno_widgets.dart';
import '../domain/photo_crop.dart';
import 'person_avatar.dart';
import 'photo_cropper.dart';
import 'profile_providers.dart';

/// "Meu perfil": the person's display name and photo.
class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  late final TextEditingController _name = TextEditingController(
    text: ref.read(authNotifierProvider).user?.name ?? '',
  );

  /// The account this screen was opened for: nothing is applied to another one.
  late final String _userId;
  ui.Image? _picked;
  bool _busy = false;
  String? _message;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _userId = ref.read(authNotifierProvider).user?.id ?? '';
  }

  @override
  void dispose() {
    _name.dispose();
    _picked?.dispose();
    super.dispose();
  }

  Future<void> _run(Future<String?> Function() action) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _message = null;
    });
    String? message;
    var failed = false;
    try {
      message = await action();
    } on AppFailure catch (e) {
      (message, failed) = (e.message, true);
    } on PhotoTooLarge catch (e) {
      (message, failed) = (e.message, true);
    } catch (_) {
      (message, failed) = ('Não foi possível concluir. Tente novamente.', true);
    }
    if (!mounted) return;
    setState(() {
      _busy = false;
      _message = message;
      _failed = failed;
    });
  }

  void _setPicked(ui.Image? image) {
    final previous = _picked;
    setState(() => _picked = image);
    // Released after the frame that stops painting it.
    if (previous != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => previous.dispose());
    }
  }

  /// Lists already loaded would still show the old name or photo.
  void _refreshLists() {
    ref.invalidate(memberFunctionsProvider);
    ref.invalidate(memberPhotosProvider);
    ref.invalidate(scheduleOverviewProvider);
    if (ref.exists(membersDirectoryNotifierProvider)) {
      ref.read(membersDirectoryNotifierProvider.notifier).refresh();
    }
  }

  Future<void> _saveName() => _run(() async {
    final saved = await ref
        .read(profileRepositoryProvider)
        .updateName(_name.text);
    if (!mounted) return null;
    ref.read(authNotifierProvider.notifier).applyProfile(_userId, name: saved);
    _refreshLists();
    _name.text = saved;
    return 'Nome atualizado.';
  });

  Future<void> _pick() => _run(() async {
    final bytes = await ref.read(profilePhotoPickerProvider)();
    if (bytes == null || !mounted) return null;
    final ui.Image image;
    try {
      image = await decodePhoto(bytes);
    } catch (_) {
      throw const PhotoTooLarge(
        'Não foi possível abrir esta imagem. Use uma foto JPEG ou PNG.',
      );
    }
    if (!mounted) {
      image.dispose();
      return null;
    }
    _setPicked(image);
    return null;
  });

  Future<void> _upload(CropSquare square) => _run(() async {
    final image = _picked;
    if (image == null) return null;
    final jpeg = await encodeCrop(image, square);
    final version = await ref
        .read(profileRepositoryProvider)
        .uploadAvatar(jpeg);
    if (!mounted) return null;
    ref
        .read(authNotifierProvider.notifier)
        .applyProfile(_userId, avatarVersion: version);
    _refreshLists();
    _setPicked(null);
    return 'Foto atualizada.';
  });

  Future<void> _remove() => _run(() async {
    await ref.read(profileRepositoryProvider).removeAvatar();
    if (!mounted) return null;
    ref
        .read(authNotifierProvider.notifier)
        .applyProfile(_userId, removeAvatar: true);
    _refreshLists();
    return 'Foto removida.';
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    // Renamed on another device: follow it, unless the field is being edited.
    ref.listen(authNotifierProvider.select((state) => state.user?.name), (
      previous,
      next,
    ) {
      if (next != null && _name.text == (previous ?? '')) _name.text = next;
    });
    final user = ref.watch(authNotifierProvider).user;
    final picked = _picked;
    final name = user?.name ?? '';
    final trimmed = name.trim();

    // Leaving in the middle of a save would leave the app showing the old data.
    return PopScope(
      canPop: !_busy,
      child: Scaffold(
        appBar: AppBar(title: const Text('Meu perfil')),
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              child: ListView(
                padding: const EdgeInsets.all(20),
                children: [
                  if (picked != null)
                    PhotoCropper(
                      image: picked,
                      busy: _busy,
                      onCancel: () => _setPicked(null),
                      onConfirm: _upload,
                    )
                  else ...[
                    Center(
                      child: PersonAvatar(
                        own: true,
                        version: user?.avatarVersion,
                        radius: 56,
                        fallback: SerenoInitials(
                          trimmed.isEmpty
                              ? '?'
                              : trimmed.characters.first.toUpperCase(),
                          highlighted: true,
                          radius: 56,
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    Wrap(
                      alignment: WrapAlignment.center,
                      spacing: 8,
                      children: [
                        OutlinedButton(
                          key: const ValueKey('profile_choose_photo'),
                          onPressed: _busy ? null : _pick,
                          child: Text(
                            user?.avatarVersion == null
                                ? 'Escolher foto'
                                : 'Trocar foto',
                          ),
                        ),
                        if (user?.avatarVersion != null)
                          TextButton(
                            onPressed: _busy ? null : _remove,
                            child: const Text('Remover foto'),
                          ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'A foto é opcional e só as pessoas dos seus ministérios '
                      'podem vê-la.',
                      textAlign: TextAlign.center,
                      style: theme.textTheme.bodySmall,
                    ),
                  ],
                  const SizedBox(height: 24),
                  TextField(
                    key: const ValueKey('profile_name_field'),
                    controller: _name,
                    maxLength: 80,
                    textCapitalization: TextCapitalization.words,
                    decoration: const InputDecoration(
                      labelText: 'Nome de exibição',
                      border: OutlineInputBorder(),
                    ),
                    onChanged: (_) => setState(() {}),
                  ),
                  Text(
                    'Aparece nas escalas, relatórios e avisos. '
                    'E-mail: ${user?.email ?? ''}',
                    style: theme.textTheme.bodySmall,
                  ),
                  const SizedBox(height: 12),
                  FilledButton(
                    key: const ValueKey('profile_save_name'),
                    onPressed:
                        _busy ||
                            _name.text.trim().length < 2 ||
                            _name.text.trim() == name
                        ? null
                        : _saveName,
                    child: const Text('Salvar nome'),
                  ),
                  if (_message != null) ...[
                    const SizedBox(height: 12),
                    Semantics(
                      liveRegion: true,
                      child: Text(
                        _message!,
                        textAlign: TextAlign.center,
                        style: theme.textTheme.bodyMedium?.copyWith(
                          color: _failed ? theme.colorScheme.error : null,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
