import Link from 'next/link';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { HOME_COPY, HOME_STEPS, TRADER_CTAS } from '@/lib/traderCopy';

export default function HomePage() {
  return (
    <div className="min-h-screen text-white flex flex-col">
      <SiteHeader />

      <main className="flex-1">
        <section className="relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/40 via-zinc-950/80 to-zinc-950" />

          <div className="relative max-w-7xl mx-auto px-6 py-20 md:py-28">
            <div className="max-w-3xl">
              <span className="dcp-badge mb-6 inline-block">{HOME_COPY.badge}</span>
              <h1 className="text-4xl md:text-6xl font-semibold tracking-tight leading-[1.1]">
                {HOME_COPY.titleLead}{' '}
                <span className="text-dcp-teal">{HOME_COPY.titleAccent}</span>{' '}
                {HOME_COPY.titleTail}
              </h1>
              <p className="mt-6 text-lg text-zinc-300 max-w-2xl leading-relaxed">
                {HOME_COPY.lede}
              </p>
              <div className="mt-10 flex flex-wrap gap-4">
                <Link href={TRADER_CTAS.connectXaman.href} className="btn btn-primary text-base px-8 py-3">
                  {TRADER_CTAS.connectXaman.label}
                </Link>
                <Link href={TRADER_CTAS.openDesk.href} className="btn btn-secondary text-base px-8 py-3">
                  {TRADER_CTAS.openDesk.label}
                </Link>
                <Link href={TRADER_CTAS.joinInvite.href} className="btn btn-secondary text-base px-8 py-3">
                  {TRADER_CTAS.joinInvite.label}
                </Link>
              </div>
              <p className="mt-6 text-sm text-zinc-500">
                {HOME_COPY.hint}
              </p>
            </div>
          </div>
        </section>

        <section id="features" className="max-w-7xl mx-auto px-6 py-16 md:py-20">
          <div className="text-center mb-12">
            <h2 className="text-2xl md:text-3xl font-semibold">{HOME_COPY.howTitle}</h2>
            <p className="text-zinc-400 mt-3 max-w-xl mx-auto">
              {HOME_COPY.howLede}
            </p>
          </div>
          <div className="grid md:grid-cols-2 gap-6">
            {HOME_STEPS.map((step, i) => (
              <div key={step.title} className="card p-6">
                <div className="text-dcp-teal text-sm font-semibold">{i + 1}</div>
                <h3 className="text-lg font-semibold mt-2">{step.title}</h3>
                <p className="text-zinc-400 mt-2 text-sm leading-relaxed">{step.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="invite" className="max-w-7xl mx-auto px-6 pb-16">
          <div className="dcp-hero p-8 md:p-10 relative">
            <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-8">
              <div>
                <h2 className="text-2xl font-semibold">{HOME_COPY.inviteTitle}</h2>
                <p className="text-zinc-300 mt-2 max-w-lg">
                  {HOME_COPY.inviteLede}
                </p>
              </div>
              <Link href={TRADER_CTAS.joinInvite.href} className="btn btn-primary text-base px-8 py-3">
                {TRADER_CTAS.joinInvite.label}
              </Link>
            </div>
          </div>
        </section>

        <section className="border-t border-[rgba(78,205,196,0.15)] bg-zinc-950/50">
          <div className="max-w-7xl mx-auto px-6 py-16 text-center">
            <h2 className="text-2xl font-semibold">{HOME_COPY.returningTitle}</h2>
            <p className="text-zinc-400 mt-2 mb-8">
              {HOME_COPY.returningLede}
            </p>
            <div className="flex flex-wrap justify-center gap-4">
              <Link href={TRADER_CTAS.connectXaman.href} className="btn btn-primary text-base px-10 py-3">
                {TRADER_CTAS.connectXaman.label}
              </Link>
              <Link href={TRADER_CTAS.openDesk.href} className="btn btn-secondary text-base px-8 py-3">
                {TRADER_CTAS.openDesk.label}
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
