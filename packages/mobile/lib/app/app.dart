import 'package:core_dart/core_dart.dart';
import 'package:flutter/material.dart';
import 'package:spendid/features/home/home_screen.dart';

/// Root widget of the spendid application.
class SpendidApp extends StatelessWidget {
  /// Creates the root widget.
  const new({super.key});

  @override
  Widget build(BuildContext context) {
    return const MaterialApp(title: appName, home: HomeScreen());
  }
}
