import { describe, expect, test } from "bun:test";
import { DEFAULT_EVENT_STREAMS_PER_ACCOUNT, UserStreams } from "../../src/services/events/user-streams";
import type { SignalStream, StreamEnd } from "../../src/services/events/user-streams";

/** Stream that writes nothing and keeps the reasons it was ended for. */
type RecordingStream = SignalStream & {
  readonly ends: StreamEnd[];
};

function silentStream(sessionId: string = "phone-session"): RecordingStream {
  const ends: StreamEnd[] = [];

  return {
    sessionId,
    ends,
    send: async () => await Promise.resolve(),
    end: async (reason) => {
      ends.push(reason);
      await Promise.resolve();
    },
  };
}

describe("UserStreams", () => {
  test("lists every stream of the accounts asked for, and none of the others", () => {
    const streams = new UserStreams();
    const [phone, laptop, other] = [silentStream(), silentStream(), silentStream()];

    streams.add("alice", phone);
    streams.add("alice", laptop);
    streams.add("bob", other);

    expect(streams.streamsOf(["alice", "carol"])).toEqual([phone, laptop]);
  });

  test("forgets a stream once it is unregistered, and is empty after the last one", () => {
    const streams = new UserStreams();
    const forgetPhone = streams.add("alice", silentStream());
    const laptop = silentStream();
    const forgetLaptop = streams.add("alice", laptop);

    forgetPhone();

    expect(streams.streamsOf(["alice"])).toEqual([laptop]);
    expect(streams.isEmpty()).toBe(false);

    forgetLaptop();

    expect(streams.streamsOf(["alice"])).toEqual([]);
    expect(streams.isEmpty()).toBe(true);
  });

  test(`holds ${DEFAULT_EVENT_STREAMS_PER_ACCOUNT} streams per account by default, then evicts the oldest`, () => {
    const streams = new UserStreams();
    const opened = Array.from({ length: DEFAULT_EVENT_STREAMS_PER_ACCOUNT + 1 }, () => silentStream());

    for (const stream of opened) {
      streams.add("alice", stream);
    }

    expect(opened.map((stream) => stream.ends)).toEqual([["evicted"], ...opened.slice(1).map(() => [])]);
    expect(streams.streamsOf(["alice"])).toEqual(opened.slice(1));
  });

  test("evicts only within the account that opened one stream too many", () => {
    const streams = new UserStreams(1);
    const [phone, laptop, other] = [silentStream(), silentStream(), silentStream()];

    streams.add("alice", phone);
    streams.add("bob", other);
    streams.add("alice", laptop);

    expect(phone.ends).toEqual(["evicted"]);
    expect(other.ends).toEqual([]);
    expect(streams.streamsOf(["alice", "bob"])).toEqual([laptop, other]);
  });

  test("ends the streams of the sessions that are no longer live as revoked, and keeps the others", () => {
    const streams = new UserStreams();
    const [phone, phoneAgain, laptop] = [silentStream("phone"), silentStream("phone"), silentStream("laptop")];

    streams.add("alice", phone);
    streams.add("alice", phoneAgain);
    streams.add("alice", laptop);

    expect(streams.endRevokedSessions("alice", new Set(["laptop"]))).toBe(2);
    expect([phone.ends, phoneAgain.ends, laptop.ends]).toEqual([["revoked"], ["revoked"], []]);
    expect(streams.streamsOf(["alice"])).toEqual([laptop]);
  });

  test("ends every stream of an account as revoked, and none of another account", () => {
    const streams = new UserStreams();
    const [phone, laptop, other] = [silentStream("phone"), silentStream("laptop"), silentStream("other")];

    streams.add("alice", phone);
    streams.add("alice", laptop);
    streams.add("bob", other);

    expect(streams.endAccount("alice")).toBe(2);
    expect([phone.ends, laptop.ends, other.ends]).toEqual([["revoked"], ["revoked"], []]);
    expect(streams.streamsOf(["alice", "bob"])).toEqual([other]);
  });
});
