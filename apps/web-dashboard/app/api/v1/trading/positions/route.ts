import { NextResponse } from 'next/server';

// Temporary static feed — bot will replace with live data
const positions = [
  { token: 'XAH', amount: '21.3321199776807', issuer: 'rswh1fvyLqHizBS2awu1vs6QcmwTBd9qiv' },
  { token: 'RLUSD', amount: '3.90374998636949', issuer: 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De' },
];

export async function GET() {
  return NextResponse.json(positions);
}
