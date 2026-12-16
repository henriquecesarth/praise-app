import 'dart:convert';
import 'dart:io';

// Test data only: do not package the corpus as an application asset.
Map<String, dynamic> loadChordEditingCorpus() {
  for (final path in [
    '../shared/fixtures/chord-editing-v1.json',
    'shared/fixtures/chord-editing-v1.json',
  ]) {
    final file = File(path);
    if (file.existsSync()) {
      return jsonDecode(file.readAsStringSync(encoding: utf8))
          as Map<String, dynamic>;
    }
  }
  throw StateError('Shared chord-editing-v1.json not found');
}
