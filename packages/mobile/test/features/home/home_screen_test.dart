import 'package:core_dart/core_dart.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:spendid/app/app.dart';

void main() {
  testWidgets('the home screen shows the application name', (tester) async {
    await tester.pumpWidget(const SpendidApp());

    expect(find.text(appName), findsOneWidget);
  });
}
