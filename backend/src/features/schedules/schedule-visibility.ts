/**
 * A schedule marked private (`isVisible: false`) belongs to the ministry admins only, even when a
 * member is on it. Records without the field are visible. `isAdmin` comes from the route's RBAC.
 */
export const isHiddenFrom = (schedule: { isVisible?: boolean }, isAdmin: boolean): boolean =>
  schedule.isVisible === false && !isAdmin;
