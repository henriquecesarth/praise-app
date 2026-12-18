import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/core/constants/legal_links.dart';

void main() {
  test('legal links are the exact public HTTPS pages', () {
    expect(
      LegalLinks.privacyPolicy,
      'https://praise-app-m7tn.vercel.app/privacidade',
    );
    expect(
      LegalLinks.accountDeletion,
      'https://praise-app-m7tn.vercel.app/exclusao-conta',
    );
    for (final url in [LegalLinks.privacyPolicy, LegalLinks.accountDeletion]) {
      final uri = Uri.parse(url);
      expect(uri.scheme, 'https');
      expect(uri.hasQuery, isFalse);
    }
  });
}
