/**
 * Local `.louvaio-rehearsal.zip` packages are discontinued: members rehearse with the multitracks the ministry's admin
 * imports. The code stays behind this flag; what a browser already imported is not deleted.
 */
export const localRehearsalPackagesEnabled = () => import.meta.env.VITE_LOCAL_REHEARSAL_PACKAGES === '1';
