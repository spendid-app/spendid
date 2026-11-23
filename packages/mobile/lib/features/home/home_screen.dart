import 'package:core_dart/core_dart.dart';
import 'package:flutter/material.dart';

/// Home screen of the skeleton: shows the application name.
class HomeScreen extends StatelessWidget {
  /// Creates the home screen.
  const new({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Center(
        child: Text(appName, style: Theme.of(context).textTheme.headlineLarge),
      ),
    );
  }
}
