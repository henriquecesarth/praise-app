import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../../app/theme/app_theme.dart';
import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../domain/simple_markdown.dart';

typedef LinkOpener = Future<void> Function(Uri uri);

/// Opens http/https links in the external browser (never inside the app).
Future<void> openExternalLink(Uri uri) async {
  try {
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  } catch (_) {
    // No browser available: nothing to open, and no unhandled error.
  }
}

/// Renders the study Markdown subset as widgets. Authored HTML is shown as
/// literal text; only http/https links are tappable.
class SimpleMarkdownView extends StatefulWidget {
  final String text;

  /// Overridden in tests; defaults to the external browser.
  final LinkOpener onOpenLink;

  const SimpleMarkdownView({
    super.key,
    required this.text,
    this.onOpenLink = openExternalLink,
  });

  @override
  State<SimpleMarkdownView> createState() => _SimpleMarkdownViewState();
}

class _SimpleMarkdownViewState extends State<SimpleMarkdownView> {
  late List<MdBlock> _blocks = parseSimpleMarkdown(widget.text);
  final List<TapGestureRecognizer> _recognizers = [];

  @override
  void didUpdateWidget(covariant SimpleMarkdownView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.text != widget.text) {
      _blocks = parseSimpleMarkdown(widget.text);
    }
  }

  @override
  void dispose() {
    _disposeRecognizers();
    super.dispose();
  }

  void _disposeRecognizers() {
    for (final r in _recognizers) {
      r.dispose();
    }
    _recognizers.clear();
  }

  TextSpan _spans(List<MdSpan> spans, TextStyle base, Color linkColor) {
    return TextSpan(
      style: base,
      children: [
        for (final span in spans)
          TextSpan(
            text: span.text,
            style: TextStyle(
              fontWeight: span.bold ? FontWeight.w700 : null,
              fontStyle: span.italic ? FontStyle.italic : null,
              color: span.href != null ? linkColor : null,
              decoration: span.href != null ? TextDecoration.underline : null,
            ),
            recognizer: span.href == null ? null : _linkTap(span.href!),
          ),
      ],
    );
  }

  TapGestureRecognizer _linkTap(String href) {
    final recognizer = TapGestureRecognizer()
      ..onTap = () {
        final uri = Uri.tryParse(href);
        if (uri != null) widget.onOpenLink(uri);
      };
    _recognizers.add(recognizer);
    return recognizer;
  }

  @override
  Widget build(BuildContext context) {
    _disposeRecognizers();
    final tones = SerenoTones.of(context);
    final theme = Theme.of(context);
    final body = (theme.textTheme.bodyLarge ?? const TextStyle())
        .copyWith(fontSize: 16, height: 1.55);
    final linkColor = tones.accentText;

    Widget rich(List<MdSpan> spans, [TextStyle? style]) => Text.rich(
          _spans(spans, style ?? body, linkColor),
        );

    final children = <Widget>[];
    for (final block in _blocks) {
      final Widget child = switch (block) {
        MdHeading(:final primary, :final spans) => Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Semantics(
              header: true,
              child: rich(
                spans,
                body.copyWith(
                  fontFamily: AppFonts.display,
                  fontWeight: FontWeight.w600,
                  fontSize: primary ? 22 : 18,
                  height: 1.3,
                ),
              ),
            ),
          ),
        MdParagraph(:final spans) => rich(spans),
        MdQuote(:final paragraphs) => Container(
            padding: const EdgeInsets.only(left: 14),
            decoration: BoxDecoration(
              border: Border(
                left: BorderSide(color: tones.accent, width: 3),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final p in paragraphs)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: rich(
                      p,
                      body.copyWith(
                        fontStyle: FontStyle.italic,
                        color: tones.muted,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        MdList(:final ordered, :final items) => Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (var n = 0; n < items.length; n++)
                Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(
                        width: 26,
                        child: Text(ordered ? '${n + 1}.' : '•', style: body),
                      ),
                      Expanded(child: rich(items[n])),
                    ],
                  ),
                ),
            ],
          ),
      };
      if (children.isNotEmpty) children.add(const SizedBox(height: 12));
      children.add(child);
    }

    return Column(
      key: const ValueKey('simple_markdown'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: children,
    );
  }
}
