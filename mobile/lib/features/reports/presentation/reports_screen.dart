import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../schedules/presentation/widgets/sereno_widgets.dart';
import '../domain/report_models.dart';
import 'commitment_card.dart';
import 'person_report_screen.dart';
import 'report_providers.dart';
import 'report_widgets.dart';

class ReportsScreen extends ConsumerStatefulWidget {
  final String ministryId;
  final String ministryName;

  const ReportsScreen({
    super.key,
    required this.ministryId,
    required this.ministryName,
  });

  @override
  ConsumerState<ReportsScreen> createState() => _ReportsScreenState();
}

class _ReportsScreenState extends ConsumerState<ReportsScreen> {
  ReportPeriod _period = ReportPeriod.quarter;
  bool _upcoming = false;

  @override
  Widget build(BuildContext context) {
    return ReportGuard(
      ministryId: widget.ministryId,
      title: 'Relatórios',
      subtitle: widget.ministryName,
      builder: (_) =>
          Consumer(builder: (context, ref, _) => _content(context, ref)),
    );
  }

  Widget _content(BuildContext context, WidgetRef ref) {
    final range = _period.range(
      ref.watch(reportClockProvider)(),
      includeUpcoming: _upcoming,
    );
    final query = (
      ministryId: widget.ministryId,
      from: range.from,
      to: range.to,
    );
    final report = ref.watch(leaderReportProvider(query));

    return ListView(
      padding: const EdgeInsets.all(reportPadding),
      children: [
        SerenoChipTheme(
          child: Wrap(
            spacing: 8,
            children: [
              for (final period in ReportPeriod.values)
                ChoiceChip(
                  label: Text(period.label),
                  selected: period == _period,
                  materialTapTargetSize: MaterialTapTargetSize.padded,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 10,
                  ),
                  onSelected: (_) => setState(() => _period = period),
                ),
              FilterChip(
                label: const Text('Incluir próximos $reportAheadDays dias'),
                selected: _upcoming,
                materialTapTargetSize: MaterialTapTargetSize.padded,
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 10,
                ),
                onSelected: (value) => setState(() => _upcoming = value),
              ),
            ],
          ),
        ),
        const SizedBox(height: 4),
        Text(
          '${brDate(range.from)} a ${brDate(range.to)} · '
          '${_upcoming ? 'inclui as escalas dos próximos $reportAheadDays dias' : 'escalas até hoje'}',
          style: TextStyle(fontSize: 12, color: SerenoTones.of(context).muted),
        ),
        const SizedBox(height: 12),
        ReportBody<LeaderReport>(
          value: report,
          loading: 'Gerando relatório...',
          onRetry: () => ref.invalidate(leaderReportProvider(query)),
          builder: (data) => _report(data, query),
        ),
      ],
    );
  }

  Widget _report(LeaderReport report, ReportQuery query) {
    final overall = report.answered(ReportType.schedule);
    final rehearsals = report.answered(ReportType.rehearsal);

    String share(ReportRate rate) {
      final value = percentOf(rate.confirmed, rate.total);
      return value == null ? '—' : '$value%';
    }

    String? invites(ReportRate rate) =>
        rate.total == 0 ? null : '${rate.confirmed} de ${rate.total} convites';

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (report.truncated) ...[
          const ReportNotice(
            'Relatório truncado: o período tem mais escalas do que o limite, '
            'e só as mais recentes entraram. Escolha um período menor.',
          ),
          const SizedBox(height: 12),
        ],
        ReportColumns(
          leftFlex: 3,
          rightFlex: 2,
          left: [
            ReportKpiGrid(
              items: [
                ReportKpi(
                  '${report.totalSchedules}',
                  report.totalSchedules == 1
                      ? 'Escala no período'
                      : 'Escalas no período',
                ),
                ReportKpi(
                  share(overall),
                  'Confirmação geral',
                  invites(overall),
                ),
                ReportKpi(
                  share(rehearsals),
                  'Presença em ensaios',
                  invites(rehearsals),
                ),
                ReportKpi(
                  '${report.people}',
                  report.people == 1 ? 'Pessoa escalada' : 'Pessoas escaladas',
                ),
              ],
            ),
            CommitmentCard(
              // A new period starts with every bar closed.
              key: ValueKey(query),
              rows: report.confirmations,
              onOpenPerson: (row) => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => PersonReportScreen(
                    ministryName: widget.ministryName,
                    personName: row.name,
                    query: (
                      ministryId: query.ministryId,
                      personId: row.id,
                      from: query.from,
                      to: query.to,
                    ),
                  ),
                ),
              ),
            ),
          ],
          right: [
            ReportCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const SerenoSectionTitle('Músicas mais tocadas'),
                  ReportRanking(
                    rows: [
                      for (final song in report.songs.take(8))
                        (
                          label: song.title,
                          detail: song.artist,
                          count: song.count,
                        ),
                    ],
                  ),
                ],
              ),
            ),
            ReportCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const SerenoSectionTitle('Artistas e estilos'),
                  const SizedBox(height: 8),
                  const SerenoLabel('Artistas'),
                  _counts(report.artists),
                  const SizedBox(height: 16),
                  const SerenoLabel('Estilos'),
                  _counts(report.classifications),
                ],
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _counts(List<ReportCount> counts) => ReportRanking(
    rows: [
      for (final item in counts.take(5))
        (label: item.name, detail: '', count: item.count),
    ],
  );
}
