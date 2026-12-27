import { toValue, type MaybeRefOrGetter } from "vue";
import { useRoute, type LocationQuery, type RouteLocationRaw } from "vue-router";
import { keptListQuery } from "../../domain/expenses/expenseQuery";
import { groupSectionLocation, type GroupSection } from "../../router/names";

/**
 * Gives the locations of the sections of the group on the screen, for the links from one to another.
 *
 * They keep the filters and the order of the expenses, which a large window lists beside every section.
 *
 * @param query - Query of the page of the group, that of the route by default.
 */
export function useSectionLocation(
  groupId: MaybeRefOrGetter<string>,
  query?: () => LocationQuery,
): (section: GroupSection) => RouteLocationRaw {
  const route = useRoute();

  return (section) => groupSectionLocation(toValue(groupId), section, keptListQuery(query?.() ?? route.query));
}
