import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HEADER_NAV,
  HOME_COPY,
  HOME_STEPS,
  JOIN_COPY,
  MERCHANT_LINKS,
  SITE_METADATA,
  TRADE_COPY,
  TRADE_STEPS,
  TRADER_CTAS,
  traderCopyBlob,
  traderCopyHasLegacyPrimaryFraming,
} from './traderCopy';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function readApp(rel: string) {
  return readFileSync(join(root, rel), 'utf8');
}

describe('traders-first copy', () => {
  it('points primary CTAs at login, auto, and join', () => {
    assert.equal(TRADER_CTAS.connectXaman.href, '/login');
    assert.equal(TRADER_CTAS.openDesk.href, '/auto');
    assert.equal(TRADER_CTAS.joinInvite.href, '/join');
    assert.equal(HEADER_NAV.getStarted.href, '/login');
    assert.equal(HEADER_NAV.desk.href, '/auto');
    assert.equal(HEADER_NAV.join.href, '/join');
    assert.equal(HEADER_NAV.signIn.href, '/login');
  });

  it('explains RegularKey-scoped non-custodial XRPL auto trade', () => {
    const copy = traderCopyBlob();
    assert.match(copy, /regularKey/i);
    assert.match(copy, /master key/);
    assert.match(copy, /never sends payments|never hold master keys|never holds master keys/);
    assert.match(copy, /dex/);
    assert.match(copy, /amm/);
    assert.match(HOME_COPY.lede, /non-custodial XRPL DEX and AMM/);
    assert.match(TRADE_COPY.lede, /RegularKey-scoped/);
    assert.match(JOIN_COPY.lede, /never holds master keys/);
  });

  it('keeps merchant routes available without using them as trader CTAs', () => {
    assert.equal(MERCHANT_LINKS.onboarding.href, '/onboarding');
    assert.equal(MERCHANT_LINKS.dashboard.href, '/dashboard');
    assert.notEqual(TRADER_CTAS.connectXaman.href, '/onboarding');
    assert.notEqual(TRADER_CTAS.openDesk.href, '/trade');
    assert.notEqual(HEADER_NAV.getStarted.href, '/trade');
  });

  it('drops payment-gateway and manual-sign framing from primary copy', () => {
    assert.equal(traderCopyHasLegacyPrimaryFraming(), false);
    assert.doesNotMatch(SITE_METADATA.title, /payment gateway/i);
    assert.doesNotMatch(SITE_METADATA.description, /accept crypto payments/i);
    assert.equal(HOME_STEPS.some((step) => /sign every trade/i.test(step.title + step.body)), false);
    assert.equal(TRADE_STEPS.some((step) => /every buy is signed/i.test(step.body)), false);
  });

  it('wires homepage, trade, header, and metadata to the traders-first copy', () => {
    const home = readApp('app/page.tsx');
    const trade = readApp('app/trade/page.tsx');
    const header = readApp('components/site-header.tsx');
    const layout = readApp('app/layout.tsx');
    const footer = readApp('components/site-footer.tsx');

    assert.match(home, /TRADER_CTAS\.connectXaman/);
    assert.match(home, /TRADER_CTAS\.openDesk/);
    assert.match(home, /TRADER_CTAS\.joinInvite/);
    assert.doesNotMatch(home, /href="\/trade"/);
    assert.doesNotMatch(home, /Create a merchant account/);
    assert.doesNotMatch(home, /dcp-hero\.jpg/);

    assert.match(trade, /TRADE_COPY\.lede/);
    assert.match(trade, /TRADER_CTAS\.connectXaman/);
    assert.match(trade, /TRADER_CTAS\.openDesk/);
    assert.match(trade, /TRADER_CTAS\.joinInvite/);
    assert.match(trade, /joinPathForCode/);
    assert.doesNotMatch(trade, /Each trade pays a/);
    assert.doesNotMatch(trade, /Create desk and sign in/);

    assert.match(header, /HEADER_NAV\.getStarted/);
    assert.match(header, /HEADER_NAV\.desk/);
    assert.doesNotMatch(header, /href="\/trade"/);
    assert.doesNotMatch(header, />\s*Chains\s*</);

    assert.match(layout, /SITE_METADATA/);
    assert.match(footer, /MERCHANT_LINKS\.onboarding/);
  });
});
