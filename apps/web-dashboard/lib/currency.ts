export function decodeCurrency(code: string) {
  if (!code) return '';
  if (code.length === 3) return code;
  if (/^[0-9A-Fa-f]{40}$/.test(code)) {
    try {
      const bytes = Buffer.from(code, 'hex');
      const text = bytes.toString('utf8').replace(/\0/g, '').trim();
      if (text) return text;
    } catch {}
  }
  return code.slice(0, 8);
}
