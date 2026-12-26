export type XamanPayloadCreated = {
  uuid: string;
  url: string;
  qr?: string;
};

export type XamanPayloadStatus = {
  uuid: string;
  signed: boolean;
  resolved: boolean;
  expired: boolean;
  account: string | null;
  hex: string | null;
};

type FetchLike = typeof fetch;

let fetchImpl: FetchLike = fetch;

export function setXamanFetchForTests(next: FetchLike | null) {
  fetchImpl = next || fetch;
}

function xamanHeaders(key: string, secret: string) {
  return {
    'Content-Type': 'application/json',
    'X-API-Key': key,
    'X-API-Secret': secret,
  };
}

export async function createXamanPayload(opts: {
  key: string;
  secret: string;
  txjson: object;
  submit?: boolean;
  expireMinutes?: number;
  instruction?: string;
  returnUrl?: { app: string; web: string };
}): Promise<{ ok: true; payload: XamanPayloadCreated } | { ok: false; error: string }> {
  const res = await fetchImpl('https://xumm.app/api/v1/platform/payload', {
    method: 'POST',
    headers: xamanHeaders(opts.key, opts.secret),
    body: JSON.stringify({
      txjson: opts.txjson,
      options: {
        submit: opts.submit === true,
        expire: opts.expireMinutes ?? 10,
        ...(opts.returnUrl ? { return_url: { app: opts.returnUrl.app, web: opts.returnUrl.web } } : {}),
      },
      custom_meta: opts.instruction ? { instruction: opts.instruction } : undefined,
    }),
  });
  const data = await res.json().catch(() => ({}));
  const uuid = typeof data?.uuid === 'string' ? data.uuid : '';
  const url = typeof data?.next?.always === 'string' ? data.next.always : '';
  if (!res.ok || !uuid || !url) {
    return { ok: false, error: data?.error?.message || data?.error?.reference || 'Xaman did not open a request.' };
  }
  return {
    ok: true,
    payload: {
      uuid,
      url,
      qr: typeof data?.refs?.qr_png === 'string' ? data.refs.qr_png : undefined,
    },
  };
}

export async function getXamanPayload(opts: {
  key: string;
  secret: string;
  uuid: string;
}): Promise<{ ok: true; status: XamanPayloadStatus } | { ok: false; error: string }> {
  const res = await fetchImpl(`https://xumm.app/api/v1/platform/payload/${encodeURIComponent(opts.uuid)}`, {
    method: 'GET',
    headers: xamanHeaders(opts.key, opts.secret),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data?.error?.message || data?.error?.reference;
    const status = `HTTP ${res.status}`;
    return {
      ok: false,
      error: detail ? `${detail} (${status})` : `Could not read the Xaman request. (${status})`,
    };
  }
  return {
    ok: true,
    status: {
      uuid: opts.uuid,
      signed: data?.meta?.signed === true,
      resolved: data?.meta?.resolved === true,
      expired: data?.meta?.expired === true,
      account: typeof data?.response?.account === 'string' ? data.response.account : null,
      hex: typeof data?.response?.hex === 'string' ? data.response.hex : null,
    },
  };
}
