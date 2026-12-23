import 'dart:convert';

import 'package:client_dart/client_dart.dart';
import 'package:test/test.dart';

const String id = '0190a0b2-0000-7000-8000-000000000001';

/// An expense as a later server could send it: a new type and split method, a longer title, a larger amount.
final String laterExpense =
    '{"id":"$id","type":"gift","title":"${'t' * 500}","description":null,"date":"2026-05-01",'
    '"amountMinor":10000000000000,"splitMethod":"itemized","categoryId":null,"payers":[],"shares":[],"rev":1,'
    '"createdBy":null,"createdAt":"2026-05-01T10:00:00.000Z","updatedAt":"2026-05-01T10:00:00.000Z"}';

Map<String, Object?> decodeObject(String text) {
  return jsonDecode(text) as Map<String, Object?>;
}

void main() {
  group('responses of a later server', () {
    test('a page of the changes decodes with a new entity kind and an expense beyond the values of today', () {
      final page = ChangesPage.fromJson(
        decodeObject(
          '{"changes":[{"seq":1,"entryId":"$id","entity":"comment","entityId":"$id","op":"upsert","rev":1,'
          '"data":$laterExpense,"summary":{},"actorUserId":null,"at":"2026-05-01T10:00:00.000Z"}],'
          '"nextSeq":1,"nextEntryId":"$id","hasMore":false,"resetRequired":false}',
        ),
      );
      final change = page.changes.single;

      expect(change.entity, const ChangeEntityUnknown('comment'));
      expect(change.entity.toJson(), 'comment');
      expect(change.data, isA<ChangeDataUnknown>());
    });

    test('the state of an entry decodes by its entity kind, whatever its lengths, ranges and enums', () {
      final change = Change.fromJson(
        decodeObject(
          '{"seq":1,"entryId":"$id","entity":"expense","entityId":"$id","op":"upsert","rev":1,'
          '"data":$laterExpense,"summary":{},"actorUserId":null,"at":"2026-05-01T10:00:00.000Z"}',
        ),
      );
      final expense = Expense.fromJson(change.data.toJson()! as Map<String, Object?>);

      expect(change.entity, ChangeEntity.expense);
      expect(expense.type, const ExpenseTypeUnknown('gift'));
      expect(expense.splitMethod, const ExpenseSplitMethodUnknown('itemized'));
      expect(expense.title, hasLength(500));
      expect(expense.amountMinor.value, 10000000000000);
    });

    test('a page of the activity decodes with a new entity kind, operation and summary field', () {
      final page = ActivityPage.fromJson(
        decodeObject(
          '{"entries":[{"seq":2,"entity":"comment","entityId":"$id","op":"resolve",'
          '"actor":{"id":"$id","name":"${'n' * 500}"},"member":{"id":null,"name":"Eve"},'
          '"bySomeoneElse":true,"participants":[],'
          '"summary":{"mentionIds":["$id"]},"at":"2026-05-01T10:00:00.000Z"}],"nextBefore":2}',
        ),
      );
      final entry = page.entries.single;

      expect(entry.entity, const ActivityEntryEntityUnknown('comment'));
      expect(entry.op, const ActivityEntryOpUnknown('resolve'));
      expect(entry.actor?.name, hasLength(500));
      expect(entry.member?.id, isNull);
      expect(entry.member?.name, 'Eve');
      expect(entry.summary['mentionIds'], [id]);
      expect(page.nextBefore, 2);
    });

    test('a page of the groups decodes with a summary beyond the values of today, and without a newest entry', () {
      const group =
          '"id":"$id","userId":"$id","title":"Trip","description":null,"icon":null,"currencyCode":"EUR","role":"auditor",'
          '"archived":false,"participantId":"$id","invitationToken":"token","changeSeq":2,"rev":1';
      final page = GroupPage.fromJson(
        decodeObject(
          '{"items":[{$group,"summary":{"balanceMinor":"-9007199254740993","totalSpentMinor":"9007199254740993",'
          '"activeParticipantCount":7,"activeParticipants":[${List.filled(7, '{"id":"$id","name":"${'n' * 500}"}').join(',')}],'
          '"latestActivity":{"seq":2,"entity":"comment","entityId":"$id","op":"resolve","actor":null,"member":null,'
          '"bySomeoneElse":false,'
          '"participants":[],"summary":{},"at":"2026-05-01T10:00:00.000Z"}}},'
          '{$group,"summary":{"balanceMinor":null,"totalSpentMinor":"0","activeParticipantCount":0,'
          '"activeParticipants":[],"latestActivity":null}}],"nextCursor":null}',
        ),
      );
      final [first, second] = page.items;

      expect(first.role, const GroupRoleUnknown('auditor'));
      expect(first.summary.balanceMinor?.value, '-9007199254740993');
      expect(first.summary.totalSpentMinor.value, '9007199254740993');
      expect(first.summary.activeParticipants, hasLength(7));
      expect(first.summary.latestActivity?.entity, const ActivityEntryEntityUnknown('comment'));
      expect(second.summary.balanceMinor, isNull);
      expect(second.summary.latestActivity, isNull);
    });

    test('the description of the server decodes with a new push provider and registration mode', () {
      final info = ServerInfo.fromJson(
        decodeObject(
          '{"version":"2.0.0","registration":"sso","sendsEmails":true,"pushProviders":["webpush","apns"],'
          '"limits":{"participantsPerGroup":1,"expensesPerGroup":1,"categoriesPerGroup":1,'
          '"photosPerExpense":1,"photoBytes":1},'
          '"minClientVersion":null}',
        ),
      );

      expect(info.registration, const ServerInfoRegistrationUnknown('sso'));
      expect(info.pushProviders, [
        ServerInfoPushProvidersItem.webpush,
        const ServerInfoPushProvidersItemUnknown('apns'),
      ]);
    });

    test('an error body decodes with a new error code', () {
      final body = ErrorBody.fromJson(decodeObject('{"code":"quota_exceeded","message":"The quota is reached."}'));

      expect(body.code, const ErrorCodeUnknown('quota_exceeded'));
    });

    test('a result of a batch decodes with a new status and rejection code', () {
      final result = MutationResult.fromJson(
        decodeObject(
          '{"mutationId":"$id","status":"deferred","code":"quota_exceeded","detail":null,"rev":null,"seq":null,'
          '"current":null,"replayed":false}',
        ),
      );

      expect(result.status, const MutationResultStatusUnknown('deferred'));
      expect(result.code, const ErrorCodeUnknown('quota_exceeded'));
    });
  });
}
