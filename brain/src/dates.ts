export const two = (n: number) => String(n).padStart(2, '0');

// Local calendar dates: UTC slicing can select a different day near midnight.
export const localDay = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const localClock = (d: Date) => `${d.getHours() % 12 || 12}:${two(d.getMinutes())} ${d.getHours() >= 12 ? 'PM' : 'AM'}`;
export const DAY = 864e5;
export const localMidnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
