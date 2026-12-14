import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../schedules/presentation/widgets/sereno_widgets.dart';
import '../domain/report_models.dart';
import 'report_providers.dart';
import 'report_widgets.dart';

/// One person's sheet for the period of the report it was opened from.
class PersonReportScreen extends ConsumerStatefulWidget {
  final String ministryName;

  /// Shown while the sheet loads.
  final String personName;
  final PersonQuery query;

  const PersonReportScreen({
    super.key,
    required this.ministryName,
    required this.personName,
    required this.query,
  });

  @override
  ConsumerState<PersonReportScreen> createState() => _PersonReportScreenState();
}

class _PersonReportScreenState extends ConsumerState<PersonReportScreen> {
  bool _historyOpen = true;

  @override
  Widget build(BuildContext context) {
    return ReportGuard(
      ministryId: widget.query.ministryId,
      title: widget.personName,
      subtitle: widget.ministryName,
      builder: (_) =>
          Consumer(builder: (context, ref, _) => _content(context, ref)),
    );
  }

  Widget _content(BuildContext context, WidgetRef ref) {
    final query = widget.query;
    return ListView(
      padding: const EdgeInsets.all(reportPadding),
      children: [
        Text(
          'Período: ${brDate(query.from)} a ${brDate(query.to)}',
          style: TextStyle(fontSize: 12, color: SerenoTones.of(context).muted),
        ),
        const SizedBox(height: 12),
        ReportBody<PersonReport>(
          value: ref.watch(personReportProvider(query)),
          loading: 'Carregando a ficha...',
          onRetry: () => ref.invalidate(personReportProvider(query)),
          builder: _sheet,
        ),
      ],
    );
  }

  Widget _sheet(PersonReport sheet) {
    ReportKpi rateKpi(ReportType type, String label) {
      final rate = sheet.rate(type);
      final share = percentOf(rate.confirmed, rate.total);
      final declined = rate.declined > 0 ? ' · ${rate.declined} recusou' : '';
      return ReportKpi(
        share == null ? '—' : '$share%',
        label,
        rate.total == 0
            ? 'Sem convites'
            : '${rate.confirmed} de ${rate.total}$declined',
      );
    }

    final numbers = ReportKpiGrid(
      items: [
        ReportKpi(
          '${sheet.timesScheduled}',
          sheet.timesScheduled == 1 ? 'Vez escalada' : 'Vezes escalada',
          sheet.roles.isEmpty ? null : sheet.roles.join(' · '),
        ),
        if (!sheet.noAccount) ...[
          rateKpi(ReportType.schedule, 'Confirmação nas escalas'),
          rateKpi(ReportType.rehearsal, 'Presença em ensaios'),
          rateKpi(ReportType.runThrough, 'Presença em repasses'),
          rateKpi(ReportType.alignment, 'Presença em reuniões'),
        ],
      ],
      extra: sheet.noAccount
          ? const ReportCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SerenoBadge('sem conta'),
                  SizedBox(height: 8),
                  Text(
                    'Não tem conta no app, então não responde a convites: '
                    'não há taxas para mostrar.',
                    style: TextStyle(fontSize: 12),
                  ),
                ],
              ),
            )
          : null,
    );
    final history = _history(sheet);
    final songs = ReportCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const SerenoSectionTitle('Músicas que tocou'),
          ReportRanking(
            empty: 'Nenhuma música nas escalas em que participou.',
            rows: [
              for (final song in sheet.songs.take(10))
                (label: song.title, detail: song.artist, count: song.count),
            ],
          ),
        ],
      ),
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (sheet.truncated) ...[
          const ReportNotice(
            'Relatório truncado: o período tem mais escalas do que o limite, '
            'e só as mais recentes entraram.',
          ),
          const SizedBox(height: 12),
        ],
        ReportColumns(
          left: [numbers, songs],
          right: [history],
          stacked: [numbers, history, songs],
        ),
      ],
    );
  }

  Widget _history(PersonReport sheet) {
    final tones = SerenoTones.of(context);
    final muted = TextStyle(fontSize: 12, color: tones.muted);
    final count = sheet.history.length;
    return ReportCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            button: true,
            expanded: _historyOpen,
            child: InkWell(
              key: const ValueKey('report_history_toggle'),
              onTap: () => setState(() => _historyOpen = !_historyOpen),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: reportTouchTarget),
                child: Row(
                  children: [
                    const Expanded(
                      child: SerenoSectionTitle('Histórico de escalas'),
                    ),
                    Text(
                      '$count ${count == 1 ? 'escala' : 'escalas'}',
                      style: muted,
                    ),
                    Icon(_historyOpen ? Icons.expand_less : Icons.expand_more),
                  ],
                ),
              ),
            ),
          ),
          if (_historyOpen) ...[
            if (sheet.history.isEmpty)
              Text('Não foi escalada neste período.', style: muted),
            for (final item in sheet.history) ...[
              Divider(height: 17, color: tones.surface2),
              Text(
                brDate(item.date),
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              Text(
                [
                  item.title.isEmpty ? 'Escala' : item.title,
                  if (item.roles.isNotEmpty) item.roles.join(', '),
                ].join(' · '),
              ),
              if (!sheet.noAccount) ...[
                const SizedBox(height: 6),
                Wrap(
                  spacing: 16,
                  runSpacing: 4,
                  children: [
                    for (final type in ReportType.values)
                      _status(
                        type,
                        type == ReportType.schedule
                            ? item.status
                            : item.events[type],
                      ),
                  ],
                ),
              ],
            ],
            if (!sheet.noAccount) ...[
              const SizedBox(height: 12),
              Text(
                'Ensaio, repasse e reunião só são pedidos a quem confirmou '
                'a escala. Mais antigas primeiro.',
                style: muted,
              ),
            ],
          ],
        ],
      ),
    );
  }

  /// The mark and the words carry the status, so it never depends on colour.
  Widget _status(ReportType type, ReportStatus? status) {
    final color = switch (status) {
      ReportStatus.confirmed => reportYesColor(context),
      ReportStatus.declined => Theme.of(context).colorScheme.error,
      _ => SerenoTones.of(context).muted,
    };
    return Text(
      status == null
          ? '${type.label}: —'
          : '${type.label}: ${status.mark} ${status.text}',
      style: TextStyle(fontSize: 13, color: color),
    );
  }
}
