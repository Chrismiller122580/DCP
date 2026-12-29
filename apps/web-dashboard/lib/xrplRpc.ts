const RPCS = ['https://xrplcluster.com', 'https://s1.ripple.com:51234'];

export type XrplRpcResult = Record<string, unknown>;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isXrplBusy(value: unknown): boolean {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  const lower = text.toLowerCase();
  return (
    lower.includes('toobusy') ||
    lower.includes('too busy') ||
    lower.includes('slowdown') ||
    lower.includes('slow down') ||
    lower.includes('rate limit') ||
    lower.includes('units quota')
  );
}

function resultLooksBusy(result: XrplRpcResult | null, raw: unknown): boolean {
  if (!result) return isXrplBusy(raw);
  if (result.status === 'error' && isXrplBusy(result.error || result.error_message || result)) return true;
  return isXrplBusy(result.error_message || result.error);
}

/**
 * JSON-RPC over HTTP. Avoids xrpl.js Client.connect(), which issues server_info
 * and is the source of public-node tooBusy / units-quota errors.
 */
export async function xrplRpc(
  method: string,
  params: Record<string, unknown>,
  options?: { retries?: number; timeoutMs?: number },
): Promise<XrplRpcResult> {
  const retries = options?.retries ?? 2;
  const timeoutMs = options?.timeoutMs ?? 12000;
  let last: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    for (const url of RPCS) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ method, params: [{ api_version: 2, ...params }] }),
          cache: 'no-store',
          signal: AbortSignal.timeout(timeoutMs),
        });
        const data = await res.json().catch(() => ({}));
        const result = (data?.result || data) as XrplRpcResult;
        if (resultLooksBusy(result, data) || res.status === 429) {
          last = result?.error_message || result?.error || data;
          continue;
        }
        if (result?.status === 'success' || result?.account_data || result?.lines || result?.transactions || result?.ledger_index) {
          return result;
        }
        last = result || data;
      } catch (e) {
        last = e;
      }
    }
    if (attempt < retries) await sleep(200 * (attempt + 1) * (attempt + 1));
  }

  const err = new Error(`${method} failed: ${String(last).slice(0, 180)}`);
  (err as Error & { busy?: boolean }).busy = isXrplBusy(last);
  throw err;
}
