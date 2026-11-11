const vietnamDayFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
});

export function vietnamDay(date: Date): string {
  const parts = Object.fromEntries(vietnamDayFormat.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function addCalendarDays(day: string, offset: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
}

export function reportBounds(from: string, to: string) {
  return {
    start: Date.parse(`${from}T00:00:00+07:00`),
    endExclusive: Date.parse(`${to}T00:00:00+07:00`) + 86_400_000,
  };
}
