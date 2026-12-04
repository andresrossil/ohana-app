const quetzales = new Intl.NumberFormat("en-GT", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const guatemalaDay = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Guatemala", day: "2-digit", month: "2-digit", year: "numeric",
});

export function adminMoney(amount: unknown, currency = "GTQ", maximumFractionDigits = 2) {
  if (amount == null) return "Pendiente";
  const value = Number(amount);
  if (currency === "GTQ") {
    const formatter = maximumFractionDigits === 2 ? quetzales : new Intl.NumberFormat("en-GT", {
      minimumFractionDigits: 2, maximumFractionDigits,
    });
    return (value < 0 ? "-Q" : "Q") + formatter.format(Math.abs(value));
  }
  return new Intl.NumberFormat("es-GT", {
    style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits,
  }).format(value);
}

export function adminDate(value: unknown) {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
  if (day) return `${day[3]}/${day[2]}/${day[1]}`;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : guatemalaDay.format(date);
}

export function tabTarget(key: string, index: number, count: number) {
  switch (key) {
    case "ArrowLeft": return (index + count - 1) % count;
    case "ArrowRight": return (index + 1) % count;
    case "Home": return 0;
    case "End": return count - 1;
    default: return undefined;
  }
}
