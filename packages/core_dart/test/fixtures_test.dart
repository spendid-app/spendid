import 'dart:convert';
import 'dart:io';

import 'package:test/test.dart';

/// Folder of the fixture files, relative to the package folder where `dart test` runs.
const String fixturesPath = '../fixtures';

/// Package configuration files that sit next to the data files without being data.
const Set<String> packageConfigFiles = {'package.json', 'tsconfig.json'};

/// Why the cases are skipped: the Dart implementations do not exist yet.
const String skipReason = 'The Dart implementation of the algorithms arrives with the basic Android app.';

/// Exponents an ISO 4217 currency can have.
const Set<int> currencyExponents = {0, 2, 3, 4};

final RegExp kebabCase = RegExp(r'^[a-z0-9]+(?:-[a-z0-9]+)*$');
final RegExp currencyCode = RegExp(r'^[A-Z]{3}$');
final RegExp isoDate = RegExp(r'^\d{4}-\d{2}-\d{2}$');

/// A fixture file read from disk.
class FixtureFile {
  /// Creates the file named [name], whose parsed JSON content is [document].
  FixtureFile(this.name, this.document);

  /// File name, for example `split.json`.
  final String name;

  /// Parsed JSON content.
  final Object? document;
}

/// Checks the shape of a fixture file and returns the problems found, empty when it is valid.
typedef Validator = List<String> Function(Object? document);

/// Data files with cases: the expected outcome of every case is a map with one of these key sets.
const Map<String, List<Set<String>>> caseOutcomes = {
  'split.json': [
    {'shares'},
    {'error'},
  ],
  'settlement.json': [
    {'balances', 'transfers'},
    {'error'},
  ],
};

/// The validator of each data file: a file without an entry has no validator, which fails the test.
final Map<String, Validator> validators = {
  for (final entry in caseOutcomes.entries) entry.key: (document) => casesProblems(document, entry.value),
  'currencies.json': currenciesProblems,
  'bounds.json': boundsProblems,
};

bool isText(Object? value) => value is String && value.isNotEmpty;

bool isInteger(Object? value) => value is int;

Map<String, Object?>? asObject(Object? value) {
  if (value is! Map<String, Object?>) {
    return null;
  }

  return value;
}

List<Object?>? asList(Object? value) {
  if (value is! List<Object?>) {
    return null;
  }

  return value;
}

/// Problems of a file of cases: a description, then cases with a unique kebab-case name and an expected outcome.
List<String> casesProblems(Object? document, List<Set<String>> outcomes) {
  final file = asObject(document);
  final cases = asList(file?['cases']);

  if (file == null || !isText(file['description']) || cases == null || cases.isEmpty) {
    return ['The file needs a description and a non-empty list of cases.'];
  }

  final problems = <String>[];
  final names = <String>{};

  for (final (index, item) in cases.indexed) {
    final fixture = asObject(item);
    final name = fixture?['name'];
    final expected = asObject(fixture?['expected']);

    if (fixture == null || name is! String || !kebabCase.hasMatch(name)) {
      problems.add('Case $index needs a kebab-case name.');
    } else if (!names.add(name)) {
      problems.add('The name "$name" is used twice.');
    }

    if (fixture == null || !isText(fixture['description'])) {
      problems.add('Case $index needs a description.');
    }

    if (expected == null ||
        !outcomes.any((keys) => keys.length == expected.length && expected.keys.every(keys.contains))) {
      problems.add('Case $index needs an expected outcome with exactly the keys of one outcome of the file.');
    }
  }

  return problems;
}

/// Problems of the currency table: three-letter codes with an exponent, and the dates of the official list.
List<String> currenciesProblems(Object? document) {
  final file = asObject(document);
  final currencies = asObject(file?['currencies']);

  final withdrawn = asObject(file?['withdrawn']);

  if (file == null || currencies == null || currencies.isEmpty) {
    return ['The file needs a non-empty table of currencies.'];
  }

  if (withdrawn == null) {
    return ['The file needs a table of withdrawn currencies.'];
  }

  final problems = <String>[];

  for (final key in ['description', 'source']) {
    if (!isText(file[key])) {
      problems.add('The field "$key" needs a text.');
    }
  }

  for (final key in ['published', 'retrieved']) {
    final value = file[key];

    if (value is! String || !isoDate.hasMatch(value)) {
      problems.add('The field "$key" needs a date written YYYY-MM-DD.');
    }
  }

  for (final code in withdrawn.keys.where(currencies.containsKey)) {
    problems.add('The currency "$code" is both in use and withdrawn.');
  }

  for (final entry in [...currencies.entries, ...withdrawn.entries]) {
    if (!currencyCode.hasMatch(entry.key) || !currencyExponents.contains(entry.value)) {
      problems.add(
        'The currency "${entry.key}" needs three uppercase letters and an exponent among $currencyExponents.',
      );
    }
  }

  return problems;
}

/// Problems of the bounds: positive integers, inclusive ranges whose minimum does not exceed the maximum, methods.
List<String> boundsProblems(Object? document) {
  final file = asObject(document);

  if (file == null || !isText(file['description'])) {
    return ['The file needs a description.'];
  }

  final problems = <String>[];

  for (final key in ['maxAmountMinor', 'percentagesTotalBasisPoints']) {
    final value = file[key];

    if (!isInteger(value) || (value! as int) < 1) {
      problems.add('The field "$key" needs a positive integer.');
    }
  }

  for (final key in ['shareWeight', 'basisPoints']) {
    final range = asObject(file[key]);
    final min = range?['min'];
    final max = range?['max'];

    if (range == null || min is! int || max is! int || min < 1 || min > max) {
      problems.add('The field "$key" needs positive integers "min" and "max", with min not above max.');
    }
  }

  final methods = asList(file['splitMethods']);

  if (methods == null || methods.isEmpty || methods.toSet().length != methods.length || !methods.every(isText)) {
    problems.add('The field "splitMethods" needs a non-empty list of distinct names.');
  }

  return problems;
}

/// The data files of the fixtures folder, sorted by name.
List<FixtureFile> readFixtureFiles() {
  final names =
      Directory(fixturesPath)
          .listSync()
          .whereType<File>()
          .map((file) => file.uri.pathSegments.last)
          .where((name) => name.endsWith('.json') && !packageConfigFiles.contains(name))
          .toList()
        ..sort();

  return [
    for (final name in names) FixtureFile(name, jsonDecode(File('$fixturesPath/$name').readAsStringSync())),
  ];
}

void main() {
  final files = readFixtureFiles();

  test('the fixtures folder holds data files', () {
    expect(files, isNotEmpty);
  });

  group('every fixture file', () {
    for (final file in files) {
      test('${file.name} has a schema', () {
        final schemaName = file.name.replaceFirst(RegExp(r'\.json$'), '.schema.json');
        final schema = jsonDecode(File('$fixturesPath/schemas/$schemaName').readAsStringSync());

        expect(schema, isA<Map<String, Object?>>());
      });

      test('${file.name} loads and is valid', () {
        final validator = validators[file.name];

        expect(validator, isNotNull, reason: 'The file has no validator in this test.');
        expect(validator!(file.document), isEmpty);
      });
    }
  });

  group('the cases wait for the Dart implementation', () {
    for (final file in files) {
      final cases = asList(asObject(file.document)?['cases']) ?? const <Object?>[];

      for (final item in cases) {
        final name = asObject(item)?['name'];

        test('${file.name}: $name', () {}, skip: skipReason);
      }
    }
  });
}
