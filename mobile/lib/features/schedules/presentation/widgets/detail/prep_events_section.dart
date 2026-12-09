import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../../app/theme/app_theme.dart';
import '../../../domain/prep_event.dart';
import '../../../domain/schedule.dart';
import '../../../domain/schedule_participant.dart';
import '../../../domain/schedule_presence.dart';
import '../../controllers/schedule_providers.dart';
import '../sereno_widgets.dart';

String _statusLabel(PrepEvent event, PrepAnswer? mine, DateTime? now) {
  if (mine == PrepAnswer.confirmed) return 'Vou';
  if (mine == PrepAnswer.declined) return 'Não vou';
  return event.isPast(now) ? 'Sem resposta' : 'Pendente';
}

String _meta(PrepEvent event) => [
      event.shortDay,
      event.time,
      if (event.location.isNotEmpty) event.location,
    ].join(' · ');

const _sheetTitleStyle = TextStyle(
  fontFamily: AppFonts.display,
  fontWeight: FontWeight.w600,
  fontSize: 20,
);

/// "Preparação" block of the schedule detail: rehearsal, run-through and
/// alignment meeting as compact rows (type · day and date · time · place ·
/// status) with Vou / Não vou. Rows the member still owes an answer for are
/// highlighted. Admins add, edit and remove events.
class PrepEventsSection extends ConsumerStatefulWidget {
  final ScheduleDetail schedule;
  final ScheduleParticipant? participant;
  final bool isAdmin;

  /// Overrides the clock in tests.
  final DateTime? now;

  const PrepEventsSection({
    super.key,
    required this.schedule,
    required this.participant,
    required this.isAdmin,
    this.now,
  });

  @override
  ConsumerState<PrepEventsSection> createState() => _PrepEventsSectionState();
}

/// One-line state of the section, shown while it is minimized.
String prepEventsSummary(
  List<PrepEvent> events,
  ScheduleParticipant? participant, [
  DateTime? now,
]) {
  if (events.isEmpty) return 'Nenhum evento';
  final total =
      '${events.length} ${events.length == 1 ? 'evento' : 'eventos'}';
  if (participant != null && participant.confirmed != true) {
    return '$total · confirme a escala para responder';
  }
  if (participant == null) return total;
  final pending = pendingPrepEvents(events, participant, now).length;
  if (pending > 0) {
    return '$total · $pending ${pending == 1 ? 'pendente' : 'pendentes'}';
  }
  final allConfirmed =
      events.every((e) => e.answerOf(participant) == PrepAnswer.confirmed);
  return '$total · ${allConfirmed ? 'tudo confirmado' : 'sem pendências'}';
}

class _PrepEventsSectionState extends ConsumerState<PrepEventsSection> {
  /// Open when the member owes an answer, closed when everything is answered.
  late bool _open = _hasPending;

  /// Once the member toggles it, their choice is never overridden.
  bool _userToggled = false;

  bool get _hasPending => pendingPrepEvents(
        widget.schedule.prepEvents,
        widget.participant,
        widget.now,
      ).isNotEmpty;

  @override
  void didUpdateWidget(covariant PrepEventsSection oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.schedule.id != widget.schedule.id ||
        oldWidget.schedule.ministryId != widget.schedule.ministryId) {
      _userToggled = false;
      _open = _hasPending;
      return;
    }
    // A new pending answer (e.g. right after confirming the schedule) opens
    // the section; answering never closes it under the member's finger.
    final hadPending = pendingPrepEvents(
      oldWidget.schedule.prepEvents,
      oldWidget.participant,
      widget.now,
    ).isNotEmpty;
    if (!_userToggled && !hadPending && _hasPending) _open = true;
  }

  void _toggle() => setState(() {
        _userToggled = true;
        _open = !_open;
      });

  @override
  Widget build(BuildContext context) {
    final schedule = widget.schedule;
    final participant = widget.participant;
    final isAdmin = widget.isAdmin;
    final now = widget.now;
    final events = schedule.prepEvents;
    if (events.isEmpty && !isAdmin) return const SizedBox.shrink();

    final tones = SerenoTones.of(context);
    final busy = ref.watch(
      scheduleDetailNotifierProvider.select((s) => s.isPrepBusy),
    );
    final error = ref.watch(
      scheduleDetailNotifierProvider.select((s) => s.prepError),
    );
    final confirmedMe = participant?.confirmed == true;
    final open = events.isEmpty || _open;
    final summary = prepEventsSummary(events, participant, now);

    return Column(
      key: const ValueKey('prep_events_section'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (events.isEmpty)
          SerenoSectionTitle(
            'Preparação',
            trailing: isAdmin
                ? TextButton(
                    key: const ValueKey('prep_edit_button'),
                    style: TextButton.styleFrom(
                        minimumSize: const Size(48, 48)),
                    onPressed: busy
                        ? null
                        : () => showPrepEventsEditor(context, schedule),
                    child: const Text('Adicionar'),
                  )
                : null,
          )
        else
          Semantics(
            button: true,
            expanded: open,
            label: 'Preparação, $summary',
            hint: open ? 'Toque para minimizar' : 'Toque para expandir',
            onTap: _toggle,
            excludeSemantics: true,
            child: InkWell(
              key: const ValueKey('prep_toggle'),
              onTap: _toggle,
              borderRadius: BorderRadius.circular(12),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 48),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            'Preparação',
                            style: TextStyle(
                              fontFamily: AppFonts.display,
                              fontWeight: FontWeight.w600,
                              fontSize: 19,
                            ),
                          ),
                          if (!open)
                            Text(
                              summary,
                              key: const ValueKey('prep_summary'),
                              style:
                                  TextStyle(color: tones.muted, fontSize: 13),
                            ),
                        ],
                      ),
                    ),
                    AnimatedRotation(
                      turns: open ? 0.5 : 0,
                      duration: const Duration(milliseconds: 150),
                      child: Icon(Icons.expand_more, color: tones.muted),
                    ),
                  ],
                ),
              ),
            ),
          ),
        if (events.isEmpty) ...[
          const SizedBox(height: 10),
          Text(
            'Nenhum ensaio, repasse ou reunião marcado.',
            style: TextStyle(color: tones.muted, fontSize: 14),
          ),
        ] else if (open) ...[
          const SizedBox(height: 6),
          if (isAdmin)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                key: const ValueKey('prep_edit_button'),
                style: TextButton.styleFrom(minimumSize: const Size(48, 48)),
                onPressed:
                    busy ? null : () => showPrepEventsEditor(context, schedule),
                child: const Text('Editar eventos'),
              ),
            ),
          if (participant != null && !confirmedMe)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(
                'Confirme a escala para responder aos eventos.',
                key: const ValueKey('prep_confirm_first'),
                style: TextStyle(color: tones.muted, fontSize: 13),
              ),
            ),
          SerenoList(
            children: [
              for (final event in events)
                PrepEventRow(
                  key: ValueKey('prep_row_${event.type.wire}'),
                  event: event,
                  schedule: schedule,
                  participant: participant,
                  isAdmin: isAdmin,
                  busy: busy,
                  now: now,
                  onAnswer: (confirmed) => ref
                      .read(scheduleDetailNotifierProvider.notifier)
                      .answerPrepEvent(
                        schedule.ministryId,
                        schedule.id,
                        event,
                        confirmed,
                      ),
                ),
            ],
          ),
        ],
        if (error != null && open)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              error,
              key: const ValueKey('prep_error'),
              style: TextStyle(
                color: Theme.of(context).colorScheme.error,
                fontSize: 13,
              ),
            ),
          ),
      ],
    );
  }
}

/// One compact event line. Buttons only exist while the member can still
/// choose (confirmed the schedule, event not past).
class PrepEventRow extends StatelessWidget {
  final PrepEvent event;
  final ScheduleDetail schedule;
  final ScheduleParticipant? participant;
  final bool isAdmin;
  final bool busy;
  final DateTime? now;
  final ValueChanged<bool> onAnswer;

  const PrepEventRow({
    super.key,
    required this.event,
    required this.schedule,
    required this.participant,
    required this.isAdmin,
    required this.busy,
    required this.onAnswer,
    this.now,
  });

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    final theme = Theme.of(context);
    final mine = event.answerOf(participant);
    final past = event.isPast(now);
    final confirmedMe = participant?.confirmed == true;
    final canAnswer = confirmedMe && !past;
    final highlighted = canAnswer && mine == null;

    String? summary;
    if (isAdmin) {
      final invited =
          schedule.participants.where((p) => p.confirmed == true).toList();
      final going = invited
          .where((p) => event.responses[p.id] == PrepAnswer.confirmed)
          .length;
      final notGoing = invited
          .where((p) => event.responses[p.id] == PrepAnswer.declined)
          .length;
      summary =
          '$going vão · $notGoing não vão · ${invited.length - going - notGoing} pendentes';
    }

    return Container(
      decoration: BoxDecoration(
        color: highlighted ? tones.pendingContainer : null,
        border: highlighted
            ? Border(left: BorderSide(color: tones.accent, width: 3))
            : null,
      ),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  event.type.label,
                  style: theme.textTheme.bodyLarge
                      ?.copyWith(fontWeight: FontWeight.w600),
                ),
              ),
              if (confirmedMe && !canAnswer)
                Text(
                  _statusLabel(event, mine, now),
                  key: ValueKey('prep_status_${event.type.wire}'),
                  style: TextStyle(color: tones.muted, fontSize: 13),
                ),
            ],
          ),
          const SizedBox(height: 2),
          Text(
            _meta(event),
            style: TextStyle(color: tones.muted, fontSize: 14),
          ),
          if (summary != null)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                summary,
                style: TextStyle(color: tones.muted, fontSize: 12),
              ),
            ),
          if (canAnswer) ...[
            const SizedBox(height: 8),
            _AnswerButtons(
              type: event.type,
              mine: mine,
              busy: busy,
              onAnswer: onAnswer,
            ),
          ],
        ],
      ),
    );
  }
}

class _AnswerButtons extends StatelessWidget {
  final PrepEventType type;
  final PrepAnswer? mine;
  final bool busy;
  final ValueChanged<bool> onAnswer;

  const _AnswerButtons({
    required this.type,
    required this.mine,
    required this.busy,
    required this.onAnswer,
  });

  @override
  Widget build(BuildContext context) {
    Widget button(String label, bool confirmed, Key key) {
      final selected =
          mine == (confirmed ? PrepAnswer.confirmed : PrepAnswer.declined);
      final onPressed = busy ? null : () => onAnswer(confirmed);
      const style = ButtonStyle(
        visualDensity: VisualDensity.compact,
        minimumSize: WidgetStatePropertyAll(Size(0, 40)),
      );
      return Semantics(
        selected: selected,
        child: selected
            ? FilledButton(
                key: key,
                onPressed: onPressed,
                style: style,
                child: Text(label),
              )
            : OutlinedButton(
                key: key,
                onPressed: onPressed,
                style: style,
                child: Text(label),
              ),
      );
    }

    return Row(
      children: [
        button('Vou', true, ValueKey('prep_going_${type.wire}')),
        const SizedBox(width: 8),
        button('Não vou', false, ValueKey('prep_not_going_${type.wire}')),
      ],
    );
  }
}

/// Offered right after the member confirms the schedule: the events still
/// unanswered. Skipping is allowed; the rows stay highlighted in the detail.
Future<void> showPendingPrepEventsSheet(
  BuildContext context, {
  required String? userId,
  required String? userName,
  DateTime? now,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) =>
        _PendingPrepSheet(userId: userId, userName: userName, now: now),
  );
}

class _PendingPrepSheet extends ConsumerStatefulWidget {
  final String? userId;
  final String? userName;
  final DateTime? now;

  const _PendingPrepSheet({this.userId, this.userName, this.now});

  @override
  ConsumerState<_PendingPrepSheet> createState() => _PendingPrepSheetState();
}

class _PendingPrepSheetState extends ConsumerState<_PendingPrepSheet> {
  /// One pop only: rebuilds during the exit animation must not pop the
  /// schedule detail underneath.
  bool _closing = false;

  @override
  Widget build(BuildContext context) {
    final userId = widget.userId;
    final userName = widget.userName;
    final now = widget.now;
    final state = ref.watch(scheduleDetailNotifierProvider);
    final schedule = state.schedule;
    final me = schedule == null
        ? null
        : findUserParticipant(schedule.participants,
            userId: userId, userName: userName);
    final pending = schedule == null
        ? const <PrepEvent>[]
        : pendingPrepEvents(schedule.prepEvents, me, now);

    // Everything answered: close on the next frame.
    if (pending.isEmpty && !_closing) {
      _closing = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && (ModalRoute.of(context)?.isCurrent ?? false)) {
          Navigator.of(context).pop();
        }
      });
    }

    final tones = SerenoTones.of(context);
    return SafeArea(
      child: SingleChildScrollView(
        key: const ValueKey('prep_pending_sheet'),
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Você vai a estes encontros?', style: _sheetTitleStyle),
            const SizedBox(height: 4),
            Text(
              'A escala foi confirmada. Responda aos eventos de preparação.',
              style: TextStyle(color: tones.muted, fontSize: 14),
            ),
            const SizedBox(height: 12),
            if (schedule != null)
              for (final event in pending)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: SerenoList(children: [
                    PrepEventRow(
                      key: ValueKey('prep_pending_${event.type.wire}'),
                      event: event,
                      schedule: schedule,
                      participant: me,
                      isAdmin: false,
                      busy: state.isPrepBusy,
                      now: now,
                      onAnswer: (confirmed) => ref
                          .read(scheduleDetailNotifierProvider.notifier)
                          .answerPrepEvent(
                            schedule.ministryId,
                            schedule.id,
                            event,
                            confirmed,
                          ),
                    ),
                  ]),
                ),
            if (state.prepError != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(
                  state.prepError!,
                  key: const ValueKey('prep_pending_error'),
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            TextButton(
              key: const ValueKey('prep_pending_skip'),
              onPressed: () {
                _closing = true;
                Navigator.of(context).pop();
              },
              child: const Text('Agora não'),
            ),
          ],
        ),
      ),
    );
  }
}

/// Admin editor: one switch per event type, with date, time and place.
Future<void> showPrepEventsEditor(
    BuildContext context, ScheduleDetail schedule) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (sheetContext) => Padding(
      padding:
          EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(sheetContext).bottom),
      child: _PrepEditorSheet(schedule: schedule),
    ),
  );
}

class _EditorDraft {
  bool enabled;
  String date;
  String time;
  final TextEditingController location;

  _EditorDraft({
    required this.enabled,
    required this.date,
    required this.time,
    required String location,
  }) : location = TextEditingController(text: location);
}

String _two(int n) => n.toString().padLeft(2, '0');

String _brDate(String iso) => iso.length == 10
    ? '${iso.substring(8)}/${iso.substring(5, 7)}/${iso.substring(0, 4)}'
    : iso;

class _PrepEditorSheet extends ConsumerStatefulWidget {
  final ScheduleDetail schedule;

  const _PrepEditorSheet({required this.schedule});

  @override
  ConsumerState<_PrepEditorSheet> createState() => _PrepEditorSheetState();
}

class _PrepEditorSheetState extends ConsumerState<_PrepEditorSheet> {
  late final Map<PrepEventType, _EditorDraft> _drafts;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _drafts = {
      for (final type in PrepEventType.values)
        type: _draftFor(type),
    };
    // Defer: providers cannot change while the tree is building.
    Future.microtask(() {
      if (mounted) {
        ref.read(scheduleDetailNotifierProvider.notifier).clearPrepError();
      }
    });
  }

  _EditorDraft _draftFor(PrepEventType type) {
    final existing =
        widget.schedule.prepEvents.where((e) => e.type == type).firstOrNull;
    return _EditorDraft(
      enabled: existing != null,
      date: existing?.date ?? widget.schedule.date,
      time: existing?.time ?? '19:00',
      location: existing?.location ?? '',
    );
  }

  @override
  void dispose() {
    for (final d in _drafts.values) {
      d.location.dispose();
    }
    super.dispose();
  }

  Future<void> _pickDate(_EditorDraft draft) async {
    final parts = draft.date.split('-').map(int.tryParse).toList();
    final initial = parts.length == 3 && !parts.contains(null)
        ? DateTime(parts[0]!, parts[1]!, parts[2]!)
        : DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(initial.year - 1),
      lastDate: DateTime(initial.year + 3),
    );
    if (picked != null && mounted) {
      setState(() => draft.date =
          '${picked.year}-${_two(picked.month)}-${_two(picked.day)}');
    }
  }

  Future<void> _pickTime(_EditorDraft draft) async {
    final parts = draft.time.split(':').map(int.tryParse).toList();
    final picked = await showTimePicker(
      context: context,
      initialTime: parts.length == 2 && !parts.contains(null)
          ? TimeOfDay(hour: parts[0]!, minute: parts[1]!)
          : const TimeOfDay(hour: 19, minute: 0),
    );
    if (picked != null && mounted) {
      setState(
          () => draft.time = '${_two(picked.hour)}:${_two(picked.minute)}');
    }
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    final ok = await ref
        .read(scheduleDetailNotifierProvider.notifier)
        .savePrepEvents(widget.schedule.ministryId, widget.schedule.id, [
      for (final type in PrepEventType.values)
        if (_drafts[type]!.enabled)
          PrepEventDraft(
            type: type,
            date: _drafts[type]!.date,
            time: _drafts[type]!.time,
            location: _drafts[type]!.location.text,
          ),
    ]);
    if (!mounted) return;
    if (ok) {
      Navigator.of(context).pop();
    } else {
      setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    final error = ref.watch(
      scheduleDetailNotifierProvider.select((s) => s.prepError),
    );
    return SafeArea(
      child: SingleChildScrollView(
        key: const ValueKey('prep_editor_sheet'),
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Eventos de preparação', style: _sheetTitleStyle),
            const SizedBox(height: 8),
            for (final type in PrepEventType.values) ...[
              SwitchListTile(
                key: ValueKey('prep_toggle_${type.wire}'),
                contentPadding: EdgeInsets.zero,
                title: Text(type.label),
                value: _drafts[type]!.enabled,
                onChanged: _saving
                    ? null
                    : (v) => setState(() => _drafts[type]!.enabled = v),
              ),
              if (_drafts[type]!.enabled) ...[
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        key: ValueKey('prep_date_${type.wire}'),
                        icon:
                            const Icon(Icons.calendar_today_outlined, size: 18),
                        label: Text(_brDate(_drafts[type]!.date)),
                        onPressed:
                            _saving ? null : () => _pickDate(_drafts[type]!),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton.icon(
                        key: ValueKey('prep_time_${type.wire}'),
                        icon: const Icon(Icons.schedule, size: 18),
                        label: Text(_drafts[type]!.time),
                        onPressed:
                            _saving ? null : () => _pickTime(_drafts[type]!),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                TextField(
                  key: ValueKey('prep_location_${type.wire}'),
                  controller: _drafts[type]!.location,
                  maxLength: 200,
                  enabled: !_saving,
                  decoration: const InputDecoration(labelText: 'Local'),
                ),
              ],
            ],
            Text(
              'Mudar a data ou o horário de um evento pede a confirmação de novo.',
              style: TextStyle(color: tones.muted, fontSize: 13),
            ),
            if (error != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  error,
                  key: const ValueKey('prep_editor_error'),
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed:
                        _saving ? null : () => Navigator.of(context).pop(),
                    child: const Text('Cancelar'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: FilledButton(
                    key: const ValueKey('prep_save_button'),
                    onPressed: _saving ? null : _save,
                    child: const Text('Salvar eventos'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
