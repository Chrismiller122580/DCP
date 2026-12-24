import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/desk/auth';

let currentGoal = 100;

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json({ goal: currentGoal });
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json();
  const goal = Number(body.goal);
  if (!isNaN(goal) && goal > 0) {
    currentGoal = goal;
  }
  return NextResponse.json({ goal: currentGoal });
}
