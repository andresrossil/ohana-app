import { deliveryZoneLabel } from "./delivery-address.ts";

type RecordData = Record<string, any>;
export type DeliveryEntry = {
  customer: string;
  phone: string;
  address: string;
  instructions: string;
  cents: number;
  currency: string;
};

const firstText = (...values: unknown[]) => values.map(value => String(value ?? "").trim()).find(Boolean) ?? "";

export function settlementDelivery(invoice: RecordData, detail: RecordData, customer?: RecordData, selectedAddress?: RecordData): DeliveryEntry {
  const { order, delivery } = detail;
  const snapshot = order.customer_snapshot ?? {};
  const address = selectedAddress?.id === delivery?.address_id && selectedAddress?.partner_id === order.customer_id
    ? selectedAddress : undefined;
  const cents = invoice.payment_method === "transfer" ? 0 : Math.round(Number(invoice.expected_cash) * 100);
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("No se pudo comprobar el monto a cobrar de una factura.");
  return {
    customer: firstText(invoice.customer, snapshot.name, customer?.name) || "—",
    phone: firstText(address?.phone, customer?.phone, customer?.phone_secondary, customer?.whatsapp, snapshot.phone) || "—",
    address: delivery?.kind === "pickup" ? "Recoger pedido" : [
      firstText(delivery?.address, invoice.address, address?.address),
      deliveryZoneLabel(delivery?.zone ?? invoice.zone),
      firstText(delivery?.department, invoice.department),
    ].filter(Boolean).join(" · ") || "—",
    instructions: firstText(address?.instructions, customer?.delivery_instructions),
    cents,
    currency: order.currency || "GTQ",
  };
}

export function deliveryMoney(cents: number, currency: string) {
  return currency === "GTQ"
    ? "Q" + (cents / 100).toLocaleString("en-GT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : (cents / 100).toLocaleString("es-GT", { style: "currency", currency });
}

export function deliveryTotals(entries: DeliveryEntry[]) {
  const amounts = new Map<string, number>();
  for (const entry of entries) amounts.set(entry.currency, (amounts.get(entry.currency) ?? 0) + entry.cents);
  return Array.from(amounts, ([currency, cents]) => deliveryMoney(cents, currency)).join(" · ");
}

export function deliveryMessage(entries: DeliveryEntry[]) {
  const blocks = entries.map((entry, index) => [
    `${index + 1}. *${entry.customer}*`,
    `Teléfono: ${entry.phone}`,
    "Dirección: " + entry.address.replace(/https?:\/\/[^\s]+/gi, link => `\n${link}\n`).trim(),
    entry.instructions && `Indicaciones: ${entry.instructions}`,
    `Monto a cobrar: *${deliveryMoney(entry.cents, entry.currency)}*`,
  ].filter(Boolean).join("\n"));
  return ["*Entregas programadas*", ...blocks, `Total de entregas: ${entries.length}\n*Total a cobrar: ${deliveryTotals(entries)}*`].join("\n\n");
}

export function courierWhatsApp(message: string, phone: string, country?: string) {
  const number = phone.replace(/^00/, "+").replace(/[\s().-]/g, "");
  const international = country === "GT" && /^\d{8}$/.test(number) ? "502" + number : number.replace(/^\+/, "");
  const recipient = /^\+?[1-9]\d{9,14}$/.test(international) ? international : "";
  const url = new URL("https://wa.me/" + recipient);
  url.searchParams.set("text", message);
  return url.href;
}
