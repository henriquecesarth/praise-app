import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../app/theme/app_theme.dart';
import '../../../core/errors/app_failure.dart';
import '../../ministry_context/presentation/controllers/ministry_context_controller.dart';
import '../../schedules/presentation/widgets/sereno_widgets.dart';
import '../domain/report_models.dart';

/// Padding around a report screen.
const reportPadding = 16.0;

/// Screen width from which a report screen has two columns.
const reportTwoColumnWidth = 840.0;

/// Smallest touch target of the report screens.
const reportTouchTarget = 48.0;

/// Shows [builder] only to an admin of [ministryId]. A screen left behind by a
/// ministry switch removes itself.
class ReportGuard extends ConsumerWidget {
  final String ministryId;
  final String title;
  final String subtitle;
  final WidgetBuilder builder;

  const ReportGuard({
    super.key,
    required this.ministryId,
    required this.title,
    required this.subtitle,
    required this.builder,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.listen<MinistryContextState>(ministryContextNotifierProvider, (
      previous,
      next,
    ) {
      final selected = next.selectedMinistry?.id;
      final route = ModalRoute.of(context);
      if (selected != null &&
          selected != ministryId &&
          route != null &&
          route.isActive &&
          !route.isFirst) {
        Navigator.of(context).removeRoute(route);
      }
    });
    final ministry = ref
        .watch(ministryContextNotifierProvider)
        .selectedMinistry;
    final allowed =
        ministry != null && ministry.id == ministryId && ministry.isAdmin;

    return Scaffold(
      appBar: serenoAppBar(context, title: title, subtitle: subtitle),
      body: SafeArea(
        child: allowed
            ? builder(context)
            : const Center(
                child: Padding(
                  padding: EdgeInsets.all(AppShape.mobileGutter),
                  child: Text(
                    'Relatórios são só para administradores do ministério.',
                    textAlign: TextAlign.center,
                  ),
                ),
              ),
      ),
    );
  }
}

/// One column, or [left] beside [right] on a wide screen.
class ReportColumns extends StatelessWidget {
  final List<Widget> left;
  final List<Widget> right;
  final int leftFlex;
  final int rightFlex;

  /// Order of the single column, when it is not [left] followed by [right].
  final List<Widget>? stacked;

  const ReportColumns({
    super.key,
    required this.left,
    required this.right,
    this.stacked,
    this.leftFlex = 1,
    this.rightFlex = 1,
  });

  Widget _column(List<Widget> children) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      for (var i = 0; i < children.length; i++) ...[
        if (i > 0) const SizedBox(height: 12),
        children[i],
      ],
    ],
  );

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        if (constraints.maxWidth < reportTwoColumnWidth - 2 * reportPadding) {
          return _column(stacked ?? [...left, ...right]);
        }
        return Row(
          key: const ValueKey('report_two_columns'),
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(flex: leftFlex, child: _column(left)),
            const SizedBox(width: 16),
            Expanded(flex: rightFlex, child: _column(right)),
          ],
        );
      },
    );
  }
}

class ReportCard extends StatelessWidget {
  final Widget child;

  const ReportCard({super.key, required this.child});

  @override
  Widget build(BuildContext context) {
    return Material(
      color: SerenoTones.of(context).card,
      borderRadius: BorderRadius.circular(AppShape.list),
      child: Padding(padding: const EdgeInsets.all(16), child: child),
    );
  }
}

class ReportKpi {
  final String value;
  final String label;
  final String? detail;

  const ReportKpi(this.value, this.label, [this.detail]);
}

/// Numbers side by side, as many as fit with at least 140 dp each.
class ReportKpiGrid extends StatelessWidget {
  final List<ReportKpi> items;
  final Widget? extra;

  const ReportKpiGrid({super.key, required this.items, this.extra});

  @override
  Widget build(BuildContext context) {
    final muted = SerenoTones.of(context).muted;
    return LayoutBuilder(
      builder: (context, constraints) {
        final columns = math.max(1, math.min(4, constraints.maxWidth ~/ 140));
        final width = (constraints.maxWidth - 8 * (columns - 1)) / columns;
        return Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final item in items)
              SizedBox(
                width: width,
                child: ReportCard(
                  child: MergeSemantics(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          item.value,
                          style: const TextStyle(
                            fontFamily: AppFonts.display,
                            fontWeight: FontWeight.w600,
                            fontSize: 30,
                          ),
                        ),
                        Text(
                          item.label,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        if (item.detail != null)
                          Text(
                            item.detail!,
                            style: TextStyle(fontSize: 12, color: muted),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
            if (extra != null) SizedBox(width: width, child: extra),
          ],
        );
      },
    );
  }
}

/// Counted rows with a bar relative to the first one.
class ReportRanking extends StatelessWidget {
  final List<({String label, String detail, int count})> rows;
  final String empty;

  const ReportRanking({
    super.key,
    required this.rows,
    this.empty = 'Sem dados no período.',
  });

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    if (rows.isEmpty) {
      return Text(empty, style: TextStyle(color: tones.muted));
    }
    final top = math.max(1, rows.first.count);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final row in rows)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Text.rich(
                        TextSpan(
                          text: row.label,
                          children: [
                            if (row.detail.isNotEmpty)
                              TextSpan(
                                text: ' · ${row.detail}',
                                style: TextStyle(color: tones.muted),
                              ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      '${row.count}×',
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                ExcludeSemantics(
                  child: LinearProgressIndicator(
                    value: row.count / top,
                    minHeight: 4,
                    borderRadius: BorderRadius.circular(2),
                    backgroundColor: tones.surface2,
                    color: tones.accent,
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

class ReportNotice extends StatelessWidget {
  final String message;

  const ReportNotice(this.message, {super.key});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: scheme.errorContainer,
          borderRadius: BorderRadius.circular(AppShape.control),
        ),
        child: Text(message, style: TextStyle(color: scheme.onErrorContainer)),
      ),
    );
  }
}

/// Loading, failure with retry, or the content.
class ReportBody<T> extends StatelessWidget {
  final AsyncValue<T> value;
  final String loading;
  final VoidCallback onRetry;
  final Widget Function(T data) builder;

  const ReportBody({
    super.key,
    required this.value,
    required this.loading,
    required this.onRetry,
    required this.builder,
  });

  @override
  Widget build(BuildContext context) {
    return value.when(
      skipLoadingOnRefresh: false,
      data: builder,
      loading: () => Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          children: [
            const CircularProgressIndicator(),
            const SizedBox(height: 12),
            Text(loading),
          ],
        ),
      ),
      error: (error, _) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ReportNotice(
            error is AppFailure
                ? error.message
                : 'Não foi possível carregar o relatório.',
          ),
          const SizedBox(height: 8),
          OutlinedButton(
            style: OutlinedButton.styleFrom(
              minimumSize: const Size(0, reportTouchTarget),
            ),
            onPressed: onRetry,
            child: const Text('Tentar novamente'),
          ),
        ],
      ),
    );
  }
}

/// Confirmed (solid), declined (stripes) and unanswered (the empty track), so
/// the three never depend on colour alone.
class ReportStackBar extends StatelessWidget {
  final ReportRate rate;

  const ReportStackBar(this.rate, {super.key});

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    return SizedBox(
      height: 12,
      width: double.infinity,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(6),
        child: CustomPaint(
          painter: _StackPainter(
            rate: rate,
            yes: reportYesColor(context),
            no: Theme.of(context).colorScheme.error,
            track: tones.surface2,
          ),
        ),
      ),
    );
  }
}

Color reportYesColor(BuildContext context) =>
    Theme.of(context).brightness == Brightness.dark
    ? AppColors.darkOnSuccessContainer
    : AppColors.onSuccessContainer;

class _StackPainter extends CustomPainter {
  final ReportRate rate;
  final Color yes;
  final Color no;
  final Color track;

  const _StackPainter({
    required this.rate,
    required this.yes,
    required this.no,
    required this.track,
  });

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = track);
    if (rate.total <= 0) return;
    final yesWidth = size.width * rate.confirmed / rate.total;
    final noWidth = size.width * rate.declined / rate.total;
    canvas.drawRect(
      Rect.fromLTWH(0, 0, yesWidth, size.height),
      Paint()..color = yes,
    );

    canvas.save();
    canvas.clipRect(Rect.fromLTWH(yesWidth, 0, noWidth, size.height));
    final stripe = Paint()
      ..color = no
      ..strokeWidth = 3;
    for (var x = yesWidth - size.height; x < yesWidth + noWidth; x += 6) {
      canvas.drawLine(
        Offset(x, size.height),
        Offset(x + size.height, 0),
        stripe,
      );
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(_StackPainter old) =>
      old.rate.confirmed != rate.confirmed ||
      old.rate.declined != rate.declined ||
      old.rate.total != rate.total ||
      old.yes != yes ||
      old.no != no ||
      old.track != track;
}
