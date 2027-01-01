export const TRADER_CTAS = {
  connectXaman: { href: '/login', label: 'Connect Xaman' },
  openDesk: { href: '/auto', label: 'Open trading desk' },
  joinInvite: { href: '/join', label: 'Join with invite code' },
} as const;

export const HOME_COPY = {
  badge: 'XRPL auto trade',
  titleLead: 'Auto-trade from your own',
  titleAccent: 'Xaman',
  titleTail: 'wallet',
  lede:
    'DCP runs non-custodial XRPL DEX and AMM trades on your wallet. You keep the master key. After you authorize a RegularKey, the desk can place scoped trades. It never holds master keys and never sends payments.',
  hint: 'New here? Join with an invite, then connect Xaman. Returning traders open the desk after SignIn.',
  howTitle: 'How auto trade works',
  howLede:
    'No seed is stored here. You approve SignIn and the RegularKey in Xaman. The automated signer can trade on DEX and AMM books only.',
  inviteTitle: 'Have an invite code?',
  inviteLede: 'Join with the code, approve Xaman SignIn, and the trading desk opens on your wallet.',
  returningTitle: 'Already trading?',
  returningLede: 'Connect Xaman with the email and wallet on your desk.',
} as const;

export const HOME_STEPS = [
  {
    title: 'Connect Xaman',
    body: 'Create or open the wallet in Xaman and fund it with XRP. DCP never asks for the secret numbers.',
  },
  {
    title: 'Authorize a RegularKey',
    body: 'Approve a scoped RegularKey in Xaman. You can revoke it later. The master key stays with you.',
  },
  {
    title: 'Open the trading desk',
    body: 'New desks start in shadow mode. The RegularKey can place DEX and AMM trades. It cannot send payments or change keys.',
  },
  {
    title: 'Share your invite',
    body: 'After you join, you get a referral code. People who use it land on the invite page.',
  },
] as const;

export const TRADE_COPY = {
  badge: 'XRPL auto trade',
  title: 'Trade from your Xaman wallet',
  lede:
    'Auto-trading lives on the desk after you connect Xaman. DCP is RegularKey-scoped: it never holds master keys and never sends payments.',
  unsignedHint: 'Join with an invite, connect Xaman, then open the trading desk.',
  signedInHint: 'Open the trading desk for RegularKey auto trade. Manual Xaman buys on this page stay available.',
  manualTitle: 'Manual Xaman desk',
  createDeskCta: 'Create a desk with an invite',
  merchantNote: 'Merchant checkout and invoices stay on the merchant pages.',
} as const;

export const TRADE_STEPS = [
  {
    title: 'Install Xaman',
    body: 'Download Xaman and create a new wallet. Write down the secret numbers. DCP never asks for them.',
  },
  {
    title: 'Fund the wallet',
    body: 'Send XRP to the r-address shown in Xaman. Leave at least 10 XRP so the account stays open and can pay the network fee.',
  },
  {
    title: 'Connect Xaman here',
    body: 'Sign in with the email and r-address on the desk. Approve the SignIn in Xaman so this browser gets a verified session.',
  },
  {
    title: 'Authorize the RegularKey',
    body: 'On the trading desk, approve the RegularKey in Xaman. Auto trade can then place DEX and AMM orders. It cannot send payments.',
  },
] as const;

export const JOIN_COPY = {
  badge: 'Invite',
  title: 'Join with an invite code',
  lede:
    'Create the desk, then approve Xaman SignIn. The trading desk opens on your wallet. DCP never holds master keys and never sends payments.',
} as const;

export const HEADER_NAV = {
  desk: { href: '/auto', label: 'Desk' },
  join: { href: '/join', label: 'Join' },
  signIn: { href: '/login', label: 'Sign in' },
  getStarted: { href: '/login', label: 'Connect Xaman' },
} as const;

export const SITE_METADATA = {
  title: 'Direct Connect Pay — XRPL auto trade',
  description:
    'Non-custodial XRPL DEX and AMM auto-trading from your Xaman wallet. RegularKey-scoped. DCP never holds master keys or sends payments.',
} as const;

export const MERCHANT_LINKS = {
  onboarding: { href: '/onboarding', label: 'Merchant account' },
  dashboard: { href: '/dashboard', label: 'Merchant dashboard' },
} as const;

const LEGACY_PRIMARY_PHRASES = [
  'you sign every trade',
  'open a desk',
  'crypto payment gateway',
  'accept crypto payments',
  'checkout',
  'pos mode',
];

export function traderCopyBlob(): string {
  return [
    HOME_COPY.badge,
    HOME_COPY.titleLead,
    HOME_COPY.lede,
    HOME_COPY.hint,
    HOME_COPY.howTitle,
    HOME_COPY.howLede,
    HOME_COPY.inviteTitle,
    HOME_COPY.inviteLede,
    HOME_COPY.returningTitle,
    HOME_COPY.returningLede,
    ...HOME_STEPS.flatMap((step) => [step.title, step.body]),
    TRADE_COPY.badge,
    TRADE_COPY.title,
    TRADE_COPY.lede,
    TRADE_COPY.unsignedHint,
    TRADE_COPY.signedInHint,
    ...TRADE_STEPS.flatMap((step) => [step.title, step.body]),
    JOIN_COPY.title,
    JOIN_COPY.lede,
    SITE_METADATA.title,
    SITE_METADATA.description,
    TRADER_CTAS.connectXaman.label,
    TRADER_CTAS.openDesk.label,
    TRADER_CTAS.joinInvite.label,
  ]
    .join(' ')
    .toLowerCase();
}

export function traderCopyHasLegacyPrimaryFraming(copy = traderCopyBlob()): boolean {
  return LEGACY_PRIMARY_PHRASES.some((phrase) => copy.includes(phrase));
}
