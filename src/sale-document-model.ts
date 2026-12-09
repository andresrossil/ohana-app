type DocumentLine = Record<string, any>;

export function saleDocumentProductName(line: DocumentLine) {
  const storedName = String(line.description ?? "").split(" · ", 1)[0].trim();
  return line.current_product_name || storedName;
}

export function visibleSaleDocumentLines(lines: DocumentLine[]) {
  return lines
    .filter((line) => !line.price_reference?.preparation_gift)
    .map((line) => ({ line, product: saleDocumentProductName(line) }));
}
