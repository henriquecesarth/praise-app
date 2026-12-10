import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../app/theme/app_theme.dart';
import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../data/notification_preferences_repository.dart';

const _categories = [
  ('schedules', 'Escalas', 'Escalação, mudanças e cancelamentos'),
  ('comments', 'Comentários', 'Comentários nas suas escalas'),
  ('announcements', 'Comunicados', 'Avisos do ministério'),
  ('preparation', 'Preparação', 'Ensaios e outros eventos da escala'),
  ('studies', 'Estudos', 'Estudo da semana publicado'),
  ('reminders', 'Lembretes de estudo', 'Terças e quintas, antes da escala'),
];

/// One switch per kind of notice.
class NotificationPreferencesScreen extends ConsumerStatefulWidget {
  const NotificationPreferencesScreen({super.key});

  @override
  ConsumerState<NotificationPreferencesScreen> createState() =>
      _NotificationPreferencesScreenState();
}

class _NotificationPreferencesScreenState
    extends ConsumerState<NotificationPreferencesScreen> {
  Map<String, bool>? _values;
  bool _failed = false;
  final _saving = <String>{};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _failed = false);
    try {
      final values =
          await ref.read(notificationPreferencesRepositoryProvider).load();
      if (mounted) setState(() => _values = values);
    } catch (_) {
      if (mounted) setState(() => _failed = true);
    }
  }

  Future<void> _set(String category, bool enabled) async {
    final previous = _values![category] ?? true;
    setState(() {
      _saving.add(category);
      _values![category] = enabled;
    });
    try {
      await ref
          .read(notificationPreferencesRepositoryProvider)
          .set(category, enabled);
    } catch (_) {
      if (!mounted) return;
      setState(() => _values![category] = previous);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Não foi possível salvar.')),
      );
    } finally {
      if (mounted) setState(() => _saving.remove(category));
    }
  }

  @override
  Widget build(BuildContext context) {
    final values = _values;
    final Widget body;
    if (_failed) {
      body = Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text('Não foi possível carregar as preferências.'),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: _load,
              child: const Text('Tentar novamente'),
            ),
          ],
        ),
      );
    } else if (values == null) {
      body = const Center(child: CircularProgressIndicator());
    } else {
      body = ListView(
        padding: const EdgeInsets.fromLTRB(
            AppShape.mobileGutter, 8, AppShape.mobileGutter, 32),
        children: [
          Text(
            'Desligar um tipo para o aviso no aparelho; ele continua na lista. '
            'Lembretes desligados não são criados.',
            style: TextStyle(color: SerenoTones.of(context).muted),
          ),
          const SizedBox(height: 12),
          SerenoList(children: [
            for (final (key, title, subtitle) in _categories)
              SwitchListTile(
                key: ValueKey('notification_pref_$key'),
                title: Text(title),
                subtitle: Text(subtitle),
                value: values[key] ?? true,
                onChanged: _saving.contains(key)
                    ? null
                    : (enabled) => _set(key, enabled),
              ),
          ]),
        ],
      );
    }

    return Scaffold(
      appBar: serenoAppBar(context, title: 'Preferências de avisos'),
      body: SafeArea(
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 720),
            child: body,
          ),
        ),
      ),
    );
  }
}
