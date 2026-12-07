import type { ChangeEntity, SplitMethod } from "@spendid/shared";

/**
 * Version of the app that reads a response, from `x-spendid-client`.
 *
 * It is undefined for a client that sends no header (the web client, served by the server itself, and API tools),
 * which reads everything the server sends.
 */
export type ClientVersion = string | undefined;

/** Values of the synchronization responses that the app reading them knows, so that the server sends no other. */
export type KnownValues = {
  readonly entity: (entity: ChangeEntity) => boolean;
  readonly splitMethod: (splitMethod: SplitMethod) => boolean;
};

/** Version of the apps that first knows each value of a list, `null` for a value of the first release. */
export type Introductions<T extends string> = Readonly<Record<T, string | null>>;

/** Versions of the apps that first know each value that the server leaves out or rewrites for an older app. */
export type ValueIntroductions = {
  readonly entities: Introductions<ChangeEntity>;
  readonly splitMethods: Introductions<SplitMethod>;
};
