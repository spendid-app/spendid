import { shallowReactive, watch } from "vue";

/**
 * The state of a form that changes what others may change too, such as an entity of the local copy.
 *
 * A change made elsewhere shows in the fields that the user did not touch: saving would undo it otherwise. A field that
 * the user changed keeps what it holds.
 *
 * @param read - Reads the fields from their source, each a primitive value.
 */
export function useFollowedState<State extends object>(read: () => State): State {
  const state: State = shallowReactive(read());

  watch(read, (next, previous) => {
    for (const field in next) {
      if (state[field] === previous[field]) {
        state[field] = next[field];
      }
    }
  });

  return state;
}
