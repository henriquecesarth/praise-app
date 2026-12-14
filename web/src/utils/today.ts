/** Schedule dates are the church's calendar (YYYY-MM-DD), never the UTC day. */
export const todayInFortaleza = (now: Date = new Date()): string => {
  // Built from parts: the layout of a whole formatted date depends on the browser's locale data.
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Fortaleza',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
};
