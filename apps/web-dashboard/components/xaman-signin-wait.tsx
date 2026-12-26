'use client';

type XamanSigninWaitProps = {
  url: string | null;
  qr: string | null;
};

export function XamanSigninWait({ url, qr }: XamanSigninWaitProps) {
  return (
    <div className="text-sm text-zinc-300 space-y-3">
      <p>Approve the SignIn in Xaman. This page waits until that wallet signs.</p>
      {qr ? <img src={qr} alt="Xaman sign-in QR" className="mx-auto rounded-lg bg-white p-2" width={180} height={180} /> : null}
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" className="btn btn-primary inline-flex w-full justify-center">
          Open in Xaman
        </a>
      ) : null}
    </div>
  );
}
