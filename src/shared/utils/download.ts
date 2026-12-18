/** Browser file download from text. One helper so every export behaves the same. */
export function downloadText(
  filename: string,
  text: string,
  mime = 'text/csv;charset=utf-8',
): void {
  if (typeof document === 'undefined') return;
  // A BOM helps Excel read UTF-8 CSV; it is noise in Markdown or plain text.
  const prefix = mime.startsWith('text/csv') ? '\uFEFF' : '';
  const blob = new Blob([`${prefix}${text}`], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
