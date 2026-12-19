import Image from 'next/image';
import Link from 'next/link';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';

const steps = [
  { title: 'Your Xaman wallet', body: 'Create the wallet in Xaman and fund it with XRP. DCP never asks for the secret numbers.' },
  { title: 'You sign every trade', body: 'A buy opens in Xaman. Nothing moves until you approve it on your phone.' },
  { title: 'A service fee', body: 'A small percent of the XRP you spend is paid to the operator before the buy.' },
  { title: 'Your own invite', body: 'You get a referral code. Share it. People who join with it are tied to you.' },
];

export default function HomePage() {
  return (
    <div className="min-h-screen text-white flex flex-col">
      <SiteHeader />

      <main className="flex-1">
        <section className="relative overflow-hidden">
          <div className="absolute inset-0">
            <Image
              src="/brand/dcp-hero.jpg"
              alt=""
              fill
              className="object-cover opacity-25"
              priority
            />
            <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/40 via-zinc-950/80 to-zinc-950" />
          </div>

          <div className="relative max-w-7xl mx-auto px-6 py-20 md:py-28">
            <div className="max-w-3xl">
              <span className="dcp-badge mb-6 inline-block">XRPL trading</span>
              <h1 className="text-4xl md:text-6xl font-semibold tracking-tight leading-[1.1]">
                Trade from your own{' '}
                <span className="text-dcp-teal">Xaman</span> wallet
              </h1>
              <p className="mt-6 text-lg text-zinc-300 max-w-2xl leading-relaxed">
                DCP is a trading desk for the XRP Ledger. You keep the keys, you sign each order,
                and a service fee is paid to the operator on every trade.
              </p>
              <div className="mt-10 flex flex-wrap gap-4">
                <Link href="/trade" className="btn btn-primary text-base px-8 py-3">
                  Open a desk
                </Link>
                <Link href="/login" className="btn btn-secondary text-base px-8 py-3">
                  Sign in
                </Link>
              </div>
              <p className="mt-6 text-sm text-zinc-500">
                New here? The setup walkthrough is on the desk. It takes a few minutes.
              </p>
            </div>
          </div>
        </section>

        <section id="features" className="max-w-7xl mx-auto px-6 py-16 md:py-20">
          <div className="text-center mb-12">
            <h2 className="text-2xl md:text-3xl font-semibold">How it works</h2>
            <p className="text-zinc-400 mt-3 max-w-xl mx-auto">
              No seed is stored here. The desk only prepares the fee and the order. Xaman signs both.
            </p>
          </div>
          <div className="grid md:grid-cols-2 gap-6">
            {steps.map((step, i) => (
              <div key={step.title} className="card p-6">
                <div className="text-dcp-teal text-sm font-semibold">{i + 1}</div>
                <h3 className="text-lg font-semibold mt-2">{step.title}</h3>
                <p className="text-zinc-400 mt-2 text-sm leading-relaxed">{step.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="chains" className="max-w-7xl mx-auto px-6 pb-16">
          <div className="dcp-hero p-8 md:p-10 relative">
            <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-8">
              <div>
                <h2 className="text-2xl font-semibold">Bring a referral code, or share yours</h2>
                <p className="text-zinc-300 mt-2 max-w-lg">
                  An invite link fills the code in for you. After you open a desk, you get a code of your own.
                </p>
              </div>
              <Link href="/trade" className="btn btn-primary text-base px-8 py-3">
                Start the tutorial
              </Link>
            </div>
          </div>
        </section>

        <section className="border-t border-[rgba(78,205,196,0.15)] bg-zinc-950/50">
          <div className="max-w-7xl mx-auto px-6 py-16 text-center">
            <h2 className="text-2xl font-semibold">Already have a desk?</h2>
            <p className="text-zinc-400 mt-2 mb-8">
              Sign in with the email and the Xaman address you used.
            </p>
            <Link href="/login" className="btn btn-primary text-base px-10 py-3">
              Sign in
            </Link>
            <p className="mt-6 text-sm text-zinc-500">
              Taking payments as a merchant?{' '}
              <Link href="/onboarding" className="text-dcp-teal hover:underline">Create a merchant account</Link>
            </p>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
