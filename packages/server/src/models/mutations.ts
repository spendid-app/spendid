/** Outcome of an applied upsert of a participant or a category. */
export type AppliedUpsert = {
  /** New revision of the entity, 1 when the upsert created it. */
  readonly rev: number;
  /** Number of the log row of the entity. */
  readonly seq: number;
};

/** Outcome of an applied delete of a participant or a category. */
export type AppliedDelete = {
  /** Number of the log row of the delete, `null` when the entity was already gone and nothing was written. */
  readonly seq: number | null;
};
