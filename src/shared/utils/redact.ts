export function redactForAI(input: object | string | null | undefined, neverSendInventoryToAI: boolean): string {
  if (!input) return '';
  let text = typeof input === 'string' ? input : JSON.stringify(input, null, 0);
  if (!neverSendInventoryToAI) return text;
  text = text.replace(/"qty"\s*:\s*-?\d+/g, '"qty":"[REDACTED]"');
  text = text.replace(/"costPrice"\s*:\s*-?\d+(\.\d+)?/g, '"costPrice":"[REDACTED]"');
  text = text.replace(/"sellingPrice"\s*:\s*-?\d+(\.\d+)?/g, '"sellingPrice":"[REDACTED]"');
  text = text.replace(/"mrp"\s*:\s*-?\d+(\.\d+)?/g, '"mrp":"[REDACTED]"');
  text = text.replace(/"components"\s*:\s*\[[^\]]*\]/g, '"components":"[REDACTED]"');
  text = text.replace(/"hsnCode"\s*:\s*"[^"]*"/g, '"hsnCode":"[REDACTED]"');
  text = text.replace(/"barcode"\s*:\s*"[^"]*"/g, '"barcode":"[REDACTED]"');
  return text;
}
