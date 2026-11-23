import 'package:core_dart/core_dart.dart';
import 'package:test/test.dart';

void main() {
  test('appName is written in lowercase', () {
    expect(appName, 'spendid');
    expect(appName, appName.toLowerCase());
  });
}
