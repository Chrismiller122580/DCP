import { loadDesk, type Member, type ServiceConfig } from '@/lib/publicDesk';
import { readMemberSessionCookie, verifyMemberSession } from '@/lib/memberSession';

export type AuthenticatedMember = {
  member: Member;
  desk: ServiceConfig;
  via: 'session' | 'token';
};

function bearerToken(request: Request): string {
  const auth = request.headers.get('authorization') || '';
  if (!auth.toLowerCase().startsWith('bearer ')) return '';
  return auth.slice(7).trim();
}

export async function authenticateMember(
  request: Request,
  options?: { allowLegacyToken?: boolean },
): Promise<AuthenticatedMember | null> {
  const desk = await loadDesk();
  const session = verifyMemberSession(readMemberSessionCookie(request));
  if (session) {
    const member = desk.members.find((row) => row.id === session.memberId);
    if (member && member.wallet === session.wallet && member.email === session.email) {
      return { member, desk, via: 'session' };
    }
  }

  if (options?.allowLegacyToken) {
    const token = bearerToken(request);
    if (token) {
      const member = desk.members.find((row) => row.token === token);
      if (member) return { member, desk, via: 'token' };
    }
  }

  return null;
}

export async function requireMemberSession(request: Request): Promise<AuthenticatedMember | null> {
  return authenticateMember(request, { allowLegacyToken: false });
}
