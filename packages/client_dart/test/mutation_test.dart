import 'dart:convert';

import 'package:client_dart/client_dart.dart';
import 'package:test/test.dart';

const String mutationId = '0190a0b2-0000-7000-8000-000000000001';

const String entityId = '0190a0b2-0000-7000-8000-000000000002';

/// Names the wire tag of a mutation through an exhaustive switch on the sealed union.
String tagOf(Mutation mutation) {
  return switch (mutation) {
    GroupUpdateMutation() => 'group.update',
    ParticipantUpsertMutation() => 'participant.upsert',
    ParticipantDeleteMutation() => 'participant.delete',
    CategoryUpsertMutation() => 'category.upsert',
    CategoryDeleteMutation() => 'category.delete',
    ExpenseUpsertMutation() => 'expense.upsert',
    ExpenseDeleteMutation() => 'expense.delete',
  };
}

Mutation decode(String text) {
  return Mutation.fromJson(jsonDecode(text) as Map<String, Object?>);
}

void main() {
  group('Mutation', () {
    test('decodes each wire tag to its variant and encodes it back unchanged', () {
      final wires = <String>[
        '{"type":"group.update","mutationId":"$mutationId","baseRev":3,"title":"Trip"}',
        '{"type":"participant.upsert","mutationId":"$mutationId","entityId":"$entityId","baseRev":null,"name":"Ada"}',
        '{"type":"participant.delete","mutationId":"$mutationId","entityId":"$entityId","baseRev":2}',
        '{"type":"category.upsert","mutationId":"$mutationId","entityId":"$entityId","name":"Food","icon":"pizza"}',
        '{"type":"category.delete","mutationId":"$mutationId","entityId":"$entityId","baseRev":1}',
        '{"type":"expense.delete","mutationId":"$mutationId","entityId":"$entityId","baseRev":4}',
      ];

      for (final wire in wires) {
        final mutation = decode(wire);

        expect(tagOf(mutation), (jsonDecode(wire) as Map<String, Object?>)['type']);
        expect(jsonEncode(mutation.toJson()), wire);
      }
    });

    test('decodes an expense creation with its nested input', () {
      final mutation = decode(
        '{"type":"expense.upsert","mutationId":"$mutationId","entityId":"$entityId","baseRev":null,"baseSeq":12,'
        '"expense":{"type":"reimbursement","title":"Back","date":"2026-11-24","amountMinor":1500,"currencyCode":"EUR",'
        '"splitMethod":"amounts","payers":[{"participantId":"$entityId","amountMinor":1500}],'
        '"shares":[{"participantId":"$mutationId","amountMinor":1500}]}}',
      );

      expect(mutation, isA<ExpenseUpsertMutation>());
      final upsert = mutation as ExpenseUpsertMutation;
      expect(upsert.baseSeq, 12);
      expect(upsert.expense.amountMinor.value, 1500);
      expect(upsert.expense.currencyCode.value, 'EUR');
    });

    test('writes the wire tag of a variant built in Dart', () {
      const mutation = ParticipantDeleteMutation(mutationId: mutationId, entityId: entityId, baseRev: 2);

      expect(mutation.toJson()['type'], 'participant.delete');
    });

    test('keeps an explicit null apart from an absent field', () {
      const cleared = GroupUpdateMutation(mutationId: mutationId, baseRev: 3, description: (value: null));
      const unchanged = GroupUpdateMutation(mutationId: mutationId, baseRev: 3);

      expect(cleared.toJson(), containsPair('description', null));
      expect(unchanged.toJson().containsKey('description'), isFalse);
    });

    test('rejects an unknown wire tag', () {
      expect(() => decode('{"type":"expense.archive","mutationId":"$mutationId"}'), throwsFormatException);
    });
  });

  group('MutationResult', () {
    test('decodes the current entity of a conflict without a discriminator', () {
      final result = MutationResult.fromJson(
        jsonDecode(
          '{"mutationId":"$mutationId","status":"conflict","replayed":false,"code":"possible_duplicate",'
          '"detail":null,"rev":null,"seq":null,'
          '"current":{"id":"$entityId","name":"Food","icon":"pizza","position":0,"rev":2}}',
        ) as Map<String, Object?>,
      );

      expect(result.status, MutationResultStatus.conflict);
      expect(result.current.asCategory, isA<Category>());
      expect(result.current.hasParticipant, isFalse);
    });

    test('decodes the rule broken by an invalid mutation', () {
      final result = MutationResult.fromJson(
        jsonDecode(
          '{"mutationId":"$mutationId","status":"rejected","replayed":false,"code":"invalid_mutation",'
          '"detail":"split.amounts_sum_mismatch","rev":null,"seq":null,"current":null}',
        ) as Map<String, Object?>,
      );

      expect(result.code, ErrorCode.invalidMutation);
      expect(result.detail, 'split.amounts_sum_mismatch');
    });
  });
}
