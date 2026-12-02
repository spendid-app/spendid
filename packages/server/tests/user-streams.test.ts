import { describe, expect, test } from "bun:test";
import { UserStreams } from "../src/utils/user-streams";
import type { SignalStream } from "../src/utils/user-streams";

function silentStream(): SignalStream {
  return { send: async () => await Promise.resolve() };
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
});
