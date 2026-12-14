import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../data/report_repository.dart';
import '../domain/report_models.dart';

final reportRepositoryProvider = Provider<ReportRepository>(
  (ref) => HttpReportRepository(apiClient: ref.watch(apiClientProvider)),
);

/// The day the periods are counted from.
final reportClockProvider = Provider<DateTime Function()>(
  (ref) => DateTime.now,
);

typedef ReportQuery = ({String ministryId, String from, String to});
typedef PersonQuery = ({
  String ministryId,
  String personId,
  String from,
  String to,
});

// The ministry and the period are the key: an answer for another one lands in a
// provider nobody watches, so it can never be shown.
final leaderReportProvider = FutureProvider.autoDispose
    .family<LeaderReport, ReportQuery>(
      (ref, query) => ref
          .watch(reportRepositoryProvider)
          .getReport(query.ministryId, from: query.from, to: query.to),
    );

final personReportProvider = FutureProvider.autoDispose
    .family<PersonReport, PersonQuery>(
      (ref, query) => ref
          .watch(reportRepositoryProvider)
          .getPersonReport(
            query.ministryId,
            query.personId,
            from: query.from,
            to: query.to,
          ),
    );
