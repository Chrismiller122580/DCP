export const TUTORIAL_DISMISS_PREFIX = 'dcp-trader-tutorial-dismissed:';

export type TutorialMember = {
  id?: string | null;
  email?: string | null;
  wallet?: string | null;
};

export function tutorialMemberKey(member: TutorialMember | null | undefined): string | null {
  if (!member) return null;
  const id = String(member.id || '').trim();
  if (id) return id;
  const email = String(member.email || '').trim().toLowerCase();
  const wallet = String(member.wallet || '').trim();
  if (email && wallet) return email + ':' + wallet;
  return null;
}

export function tutorialDismissStorageKey(memberKey: string): string {
  return TUTORIAL_DISMISS_PREFIX + memberKey;
}

export function isTutorialDismissed(
  storage: Pick<Storage, 'getItem'>,
  memberKey: string | null,
): boolean {
  if (!memberKey) return false;
  return storage.getItem(tutorialDismissStorageKey(memberKey)) === '1';
}

export function setTutorialDismissed(
  storage: Pick<Storage, 'setItem' | 'removeItem'>,
  memberKey: string | null,
  dismissed: boolean,
) {
  if (!memberKey) return;
  const key = tutorialDismissStorageKey(memberKey);
  if (dismissed) storage.setItem(key, '1');
  else storage.removeItem(key);
}

export function shouldShowTraderTutorial(opts: { signedIn: boolean; dismissed: boolean }): boolean {
  return opts.signedIn && !opts.dismissed;
}
