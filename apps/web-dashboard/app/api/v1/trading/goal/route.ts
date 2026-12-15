import { NextResponse } from 'next/server';

let currentGoal = 100;

export async function GET() {
  return NextResponse.json({ goal: currentGoal });
}

export async function POST(request: Request) {
  const body = await request.json();
  const goal = Number(body.goal);
  if (!isNaN(goal) && goal > 0) {
    currentGoal = goal;
  }
  return NextResponse.json({ goal: currentGoal });
}
