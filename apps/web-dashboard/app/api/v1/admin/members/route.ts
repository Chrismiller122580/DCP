import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/desk/auth';
import {
  adminCreateMemberRegularKeyPayload,
  adminPayloadHasSecrets,
  adminProvisionMemberSigner,
  adminSetMemberShadowEnabled,
  adminVerifyMemberRegularKey,
  findDeskMember,
  listAdminMemberOnboarding,
} from '@/lib/adminMembers';

export const dynamic = 'force-dynamic';

function unauthorized() {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}

function jsonSafe(body: unknown, status = 200) {
  if (adminPayloadHasSecrets(body)) {
    return NextResponse.json({ error: 'Refusing to return custodial key material.' }, { status: 500 });
  }
  return NextResponse.json(body, { status });
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return unauthorized();
  const members = await listAdminMemberOnboarding();
  return jsonSafe({ members });
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return unauthorized();
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const memberId = String(body.memberId || '').trim();
  const action = String(body.action || '').trim();
  const member = await findDeskMember(memberId);
  if (!member) return NextResponse.json({ error: 'Member not found.' }, { status: 404 });

  if (action === 'provision') {
    const result = await adminProvisionMemberSigner(member);
    if (!result.ok) return jsonSafe({ error: result.error }, result.status);
    return jsonSafe(result);
  }

  if (action === 'regular-key') {
    const result = await adminCreateMemberRegularKeyPayload(member);
    if (!result.ok) return jsonSafe({ error: result.error, code: result.code }, result.status);
    return jsonSafe(result);
  }

  if (action === 'verify') {
    const result = await adminVerifyMemberRegularKey(member);
    if (!result.ok) {
      return jsonSafe({
        error: result.error,
        code: result.code,
        ledgerRegularKey: 'ledgerRegularKey' in result ? result.ledgerRegularKey : undefined,
        expectedRegularKey: 'expectedRegularKey' in result ? result.expectedRegularKey : undefined,
        member: result.member,
      }, result.status);
    }
    return jsonSafe(result);
  }

  if (action === 'set-enabled') {
    const result = await adminSetMemberShadowEnabled(member, body);
    if (!result.ok) {
      return jsonSafe({
        error: result.error,
        code: result.code,
        member: result.member,
      }, result.status);
    }
    return jsonSafe(result);
  }

  if (action === 'set-mode' || body.mode === 'live') {
    return jsonSafe({
      error: 'Admin cannot switch a member to live mode. The trader must do that on /auto.',
      code: 'LIVE_MODE_TRADER_ONLY',
    }, 403);
  }

  return NextResponse.json({ error: 'Unknown admin onboarding action.' }, { status: 400 });
}
