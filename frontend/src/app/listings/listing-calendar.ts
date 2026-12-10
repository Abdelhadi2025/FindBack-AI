const parisCalendar = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short' });

export function parisToday(now = new Date()) {
  const [day, month, year] = parisCalendar.format(now).split('/');
  return `${year}-${month}-${day}`;
}

export function validEventDate(value: string, minimum: string, maximum = parisToday()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < minimum || value > maximum) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
