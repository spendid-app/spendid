/** Open stream of one device, which can be told that a group changed. */
export type SignalStream = {
  /** Writes the signal to the device; resolves once it is written, never rejects. */
  readonly send: (groupId: string, seq: number) => Promise<void>;
};

/** Open signal streams, by account: each device of an account holds one stream. */
export class UserStreams {
  readonly #streams = new Map<string, Set<SignalStream>>();

  /**
   * Registers the stream of a device until it ends.
   *
   * @param userId - Account that opened the stream.
   * @param stream - Stream that was just opened.
   * @returns Unregisters the stream, to call when it ends.
   */
  add(userId: string, stream: SignalStream): () => void {
    const streams = this.#streams.get(userId) ?? new Set<SignalStream>();

    streams.add(stream);
    this.#streams.set(userId, streams);

    return (): void => {
      streams.delete(stream);

      if (streams.size === 0) {
        this.#streams.delete(userId);
      }
    };
  }

  /** Number of open streams, of every account. */
  count(): number {
    let open = 0;

    for (const streams of this.#streams.values()) {
      open += streams.size;
    }

    return open;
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
}
