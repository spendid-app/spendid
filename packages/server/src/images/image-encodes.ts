/**
 * Images re-encoded at once unless `IMAGE_ENCODES` sets another number; the others wait their turn.
 *
 * Decoding the largest accepted image takes over a hundred MiB: two at once keep a small instance within its memory.
 */
export const DEFAULT_IMAGE_ENCODES = 2;
