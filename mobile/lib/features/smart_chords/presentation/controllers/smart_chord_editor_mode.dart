import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Whether the chord form opens in the Visual editor (true, the default) or in
/// Text mode. Kept for the running session only; it changes how the same
/// bracket text is edited, never the saved format.
final smartChordVisualModeProvider = StateProvider<bool>((ref) => true);
