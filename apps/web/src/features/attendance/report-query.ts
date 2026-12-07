/** The query of the report and of its CSV: one place, so both always carry the same filters. */
export function reportQuery(month: string, groupId: string | undefined) {
  return { month, ...(groupId ? { groupId } : {}) };
}
