import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../schedules/presentation/controllers/schedule_overview_providers.dart';
import 'profile_providers.dart';

/// Names and photos may change on the web while the app is in the background:
/// reads them again when it comes back.
class ForegroundRefresh extends ConsumerStatefulWidget {
  final Widget child;

  const ForegroundRefresh({super.key, required this.child});

  @override
  ConsumerState<ForegroundRefresh> createState() => _ForegroundRefreshState();
}

class _ForegroundRefreshState extends ConsumerState<ForegroundRefresh> {
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    // `onShow` follows a real absence, not a glance at the notification shade.
    _lifecycle = AppLifecycleListener(onShow: _refresh);
  }

  void _refresh() {
    ref.read(authNotifierProvider.notifier).refreshProfile();
    ref.read(avatarProbeEpochProvider.notifier).state++;
    ref.invalidate(memberPhotosProvider);
    // Other people's names, on lists already loaded.
    ref.invalidate(memberFunctionsProvider);
    ref.invalidate(scheduleOverviewProvider);
    if (ref.exists(membersDirectoryNotifierProvider)) {
      ref.read(membersDirectoryNotifierProvider.notifier).refresh(silent: true);
    }
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
