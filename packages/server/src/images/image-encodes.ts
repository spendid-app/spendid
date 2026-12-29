/**
 * Images re-encoded at once unless `IMAGE_ENCODES` sets another number; the others wait their turn.
 *
 * Decoding the largest accepted image takes up to about 530 MiB: two at once fit in the memory limit of the Compose
 * files.
 */
export const DEFAULT_IMAGE_ENCODES = 2;
