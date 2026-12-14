import 'package:flutter/material.dart';

import '../../schedules/presentation/widgets/sereno_widgets.dart';
import '../domain/report_models.dart';
import 'report_widgets.dart';

/// "Compromisso da equipe": a stacked bar per person and type. Tapping a bar
/// shows its numbers in a line below it, one line open at a time.
class CommitmentCard extends StatefulWidget {
  final List<ConfirmationRow> rows;
  final void Function(ConfirmationRow row) onOpenPerson;

  const CommitmentCard({
    super.key,
    required this.rows,
    required this.onOpenPerson,
  });

  @override
  State<CommitmentCard> createState() => _CommitmentCardState();
}

class _CommitmentCardState extends State<CommitmentCard> {
  /// Person index and type of the open bar.
  (int, ReportType)? _open;

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    final muted = TextStyle(fontSize: 12, color: tones.muted);
    return ReportCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const SerenoSectionTitle('Compromisso da equipe'),
          const SizedBox(height: 8),
          const _Legend(),
          if (widget.rows.isEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Text('Sem dados no período.', style: muted),
            ),
          for (var i = 0; i < widget.rows.length; i++) ...[
            const SizedBox(height: 8),
            Divider(height: 1, color: tones.surface2),
            ..._person(i, widget.rows[i], muted),
          ],
          const SizedBox(height: 12),
          Text(
            'Ensaio, repasse e reunião contam só quem confirmou a escala.',
            style: muted,
          ),
        ],
      ),
    );
  }

  List<Widget> _person(int index, ConfirmationRow row, TextStyle muted) {
    return [
      Semantics(
        button: true,
        label:
            'Abrir ficha de ${row.name}${row.noAccount ? ', sem conta' : ''}',
        excludeSemantics: true,
        onTap: () => widget.onOpenPerson(row),
        child: InkWell(
          key: ValueKey('report_person_$index'),
          onTap: () => widget.onOpenPerson(row),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: reportTouchTarget),
            child: Row(
              children: [
                Expanded(
                  child: Row(
                    children: [
                      Flexible(
                        child: Text(
                          row.name,
                          style: const TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      if (row.noAccount) ...[
                        const SizedBox(width: 8),
                        const SerenoBadge('sem conta'),
                      ],
                    ],
                  ),
                ),
                const Icon(Icons.chevron_right),
              ],
            ),
          ),
        ),
      ),
      if (row.roles.isNotEmpty) Text(row.roles.join(' · '), style: muted),
      if (!row.noAccount) _bars(index, row, muted),
    ];
  }

  Widget _bars(int index, ConfirmationRow row, TextStyle muted) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final perRow = constraints.maxWidth >= 280 ? 2 : 1;
        const types = ReportType.values;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (var start = 0; start < types.length; start += perRow) ...[
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  for (var j = start; j < start + perRow; j++) ...[
                    if (j > start) const SizedBox(width: 16),
                    Expanded(child: _cell(index, row, types[j], muted)),
                  ],
                ],
              ),
              for (var j = start; j < start + perRow; j++)
                if (_open == (index, types[j]))
                  _values(row.rate(types[j]), types[j]),
            ],
          ],
        );
      },
    );
  }

  Widget _cell(
    int index,
    ConfirmationRow row,
    ReportType type,
    TextStyle muted,
  ) {
    final rate = row.rate(type);
    final header = Row(
      children: [
        Expanded(child: Text(type.label, style: muted)),
        Text(
          rate.total == 0 ? '—' : '${rate.confirmed}/${rate.total}',
          style: muted,
        ),
      ],
    );
    if (rate.total == 0) {
      return Semantics(
        label: '${row.name}, ${type.label}: sem dados',
        excludeSemantics: true,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: reportTouchTarget),
          child: header,
        ),
      );
    }
    void toggle() =>
        setState(() => _open = _open == (index, type) ? null : (index, type));
    return Semantics(
      button: true,
      expanded: _open == (index, type),
      label: '${row.name}, ${type.label}: ${_summary(rate)}',
      excludeSemantics: true,
      onTap: toggle,
      child: InkWell(
        key: ValueKey('report_bar_${index}_${type.wire}'),
        onTap: toggle,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: reportTouchTarget),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [header, const SizedBox(height: 4), ReportStackBar(rate)],
          ),
        ),
      ),
    );
  }

  String _summary(ReportRate rate) =>
      'Confirmou ${rate.confirmed} · Recusou ${rate.declined} · '
      'Sem resposta ${rate.unanswered} · '
      '${percentOf(rate.confirmed, rate.total)}% confirmaram';

  Widget _values(ReportRate rate, ReportType type) {
    return Padding(
      key: const ValueKey('report_bar_values'),
      padding: const EdgeInsets.only(bottom: 8),
      child: Text(
        '${type.label}: ${_summary(rate)}',
        style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
      ),
    );
  }
}

class _Legend extends StatelessWidget {
  const _Legend();

  @override
  Widget build(BuildContext context) {
    Widget item(String label, ReportRate sample) => Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        SizedBox(width: 20, child: ReportStackBar(sample)),
        const SizedBox(width: 6),
        Flexible(child: Text(label, style: const TextStyle(fontSize: 12))),
      ],
    );
    return Wrap(
      spacing: 16,
      runSpacing: 4,
      children: [
        item('Confirmou', const ReportRate(confirmed: 1, total: 1)),
        item('Recusou', const ReportRate(declined: 1, total: 1)),
        item('Sem resposta', const ReportRate(total: 1)),
      ],
    );
  }
}
