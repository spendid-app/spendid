/** Streams an account holds open at once unless `EVENT_STREAMS_PER_ACCOUNT` sets another number. */
export const DEFAULT_EVENT_STREAMS_PER_ACCOUNT = 10;

/**
 * Why the server ends a stream before its client goes away.
 *
 * - `revoked`: its session was revoked or expired; the client gets 401 when it reconnects.
 * - `evicted`: its account opened one stream more than it may hold, and this one was the oldest.
 */
export type StreamEnd = "revoked" | "evicted";

/** Open stream of one device, which can be told that a group changed, and ended. */
export type SignalStream = {
  /** Session the stream was opened with. */
  readonly sessionId: string;
  /** Writes the signal to the device; resolves once it is written, never rejects. */
  readonly send: (groupId: string, seq: number) => Promise<void>;
  /** Ends the stream; resolves once it is closed or aborted, never rejects. */
  readonly end: (reason: StreamEnd) => Promise<void>;
};

/**
 * Open signal streams, by account: each device of an account holds one stream.
 *
 * An account holds at most a given number of streams: opening one more ends its oldest.
 */
export class UserStreams {
  readonly #streams = new Map<string, Set<SignalStream>>();
  readonly #maxPerAccount: number;

  /**
   * @param maxPerAccount - Streams an account holds open at once; {@link DEFAULT_EVENT_STREAMS_PER_ACCOUNT} by default.
   */
  constructor(maxPerAccount: number = DEFAULT_EVENT_STREAMS_PER_ACCOUNT) {
    this.#maxPerAccount = maxPerAccount;
  }

  /**
   * Registers the stream of a device until it ends, and ends the oldest streams of the account beyond its limit.
   *
   * @param userId - Account that opened the stream.
   * @param stream - Stream that was just opened.
   * @returns Unregisters the stream, to call when it ends.
   */
  add(userId: string, stream: SignalStream): () => void {
    const streams = this.#streams.get(userId) ?? new Set<SignalStream>();

    streams.add(stream);
    this.#streams.set(userId, streams);
    this.#evictBeyondLimit(streams);

    return (): void => {
      this.#forget(userId, stream);
    };
  }

  /** Whether no account has a stream open. */
  isEmpty(): boolean {
    return this.#streams.size === 0;
  }

  /**
   * Lists the open streams of some accounts.
   *
   * @param userIds - Accounts whose streams are wanted.
   * @returns Every stream of these accounts, none for an account without a stream.
   */
  streamsOf(userIds: Iterable<string>): SignalStream[] {
    const streams: SignalStream[] = [];

    for (const userId of userIds) {
      streams.push(...(this.#streams.get(userId) ?? []));
    }

    return streams;
  }

  /**
   * Ends the streams of an account whose session is no longer one of its live sessions.
   *
   * The streams are unregistered at once, so that they get no more signal, and ended in the background: a client that
   * stops reading never holds up the revocation that ends its stream.
   *
   * @param userId - Account whose sessions changed.
   * @param liveSessionIds - Sessions of the account that are still valid.
   * @returns The number of streams ended.
   */
  endRevokedSessions(userId: string, liveSessionIds: ReadonlySet<string>): number {
    return this.#end(
      userId,
      this.streamsOf([userId]).filter((stream) => !liveSessionIds.has(stream.sessionId)),
    );
  }

  /**
   * Ends every stream of an account whose sessions were all revoked.
   *
   * The streams end in the background, as {@link UserStreams.endRevokedSessions} ends them.
   *
   * @param userId - Account whose sessions were revoked.
   * @returns The number of streams ended.
   */
  endAccount(userId: string): number {
    return this.#end(userId, this.streamsOf([userId]));
  }

  #end(userId: string, streams: readonly SignalStream[]): number {
    for (const stream of streams) {
      this.#forget(userId, stream);
      void stream.end("revoked");
    }

    return streams.length;
  }

  #evictBeyondLimit(streams: Set<SignalStream>): void {
    for (const stream of streams) {
      if (streams.size <= this.#maxPerAccount) {
        return;
      }

      streams.delete(stream);
      void stream.end("evicted");
    }
  }

  #forget(userId: string, stream: SignalStream): void {
    const streams = this.#streams.get(userId);

    streams?.delete(stream);

    if (streams?.size === 0) {
      this.#streams.delete(userId);
    }
  }
}
