'use client';

import { useEffect, useState, useRef, type ReactNode } from 'react';
import { CoinChart } from '@/components/CoinChart';
import { TradeBanner } from './TradeBanner';
import { subscribePhone } from '@/lib/phonePush';
import { adminSessionToken } from '@/lib/adminSession';
import {
  isOpenTradePosition,
  isSellPending,
  openTradePositions,
  positionKey,
  positionToken,
  sellRequestFor,
  type DeskPosition,
  type SellAction,
} from '@/lib/desk/openPositions';
import { currencyKeys, decodeCurrency } from '@/lib/currency';


type ScanRow = { token?: string; passed?: boolean; reason?: string };
type ScoreRules = { maxDrawdownPct: number; minVolumePace: number; min24hMove: number; maxSpreadPct: number };

function grab(re: RegExp, text: string): number | null {
  const m = text.match(re);
  return m ? Number(m[1]) : null;
}

function scoreToken(row: ScanRow, rules: ScoreRules) {
  const reason = row.reason || '';
  const raw = row as ScanRow & Record<string, unknown>;
  const given = (keys: string[]) => {
    for (const key of keys) {
      const n = Number(raw[key]);
      if (Number.isFinite(n)) return n;
    }
    return null;
  };
  const move24 = given(['move24h', 'move24', 'h24', 'change24h', 'move'])
    ?? grab(/24h move\s+([+-]?[0-9.]+)%/i, reason)
    ?? grab(/24h\s+([+-]?[0-9.]+)%/i, reason)
    ?? grab(/([+-]?[0-9.]+)%\s+over\s+24/i, reason);
  const move4 = grab(/4h ago,\s*([+-]?[0-9.]+)%/i, reason);
  const move = move24 ?? move4;
  const moveLabel = move24 != null ? '24h' : '4h';
  const pace = given(['pace', 'volumePace', 'volPace']) ?? grab(/vol(?:ume)? pace(?:\s+at)?\s+([0-9.]+)x/i, reason);
  const spread = given(['spread', 'spreadPct']) ?? grab(/(?:book\s+)?spread\s+([0-9.]+)%/i, reason) ?? grab(/([0-9.]+)%\s+spread/i, reason);
  const coverage = given(['coverage', 'feeCoverage']) ?? grab(/fee coverage(?:\s+of)?\s+([0-9.]+)x/i, reason) ?? grab(/coverage\s+([0-9.]+)x/i, reason);
  const tooBig = /TRADE_TOO_LARGE/i.test(reason);
  const fails: string[] = [];
  const fixes: { key: keyof ScoreRules; value: number; label: string }[] = [];
  if (move != null && move < rules.min24hMove) {
    const value = Math.max(0, Math.floor(move * 10) / 10);
    fails.push(`${moveLabel} ${move}% under ${rules.min24hMove}%`);
    if (move >= 0 && value < rules.min24hMove) fixes.push({ key: 'min24hMove', value, label: `Allow ${value}% moves` });
  }
  if (move != null && move > 20) fails.push(`${moveLabel} ${move}% over the 20% cap`);
  if (pace != null && pace < rules.minVolumePace) {
    const value = Math.floor(pace * 10) / 10;
    fails.push(`volume ${pace}x under ${rules.minVolumePace}x`);
    fixes.push({ key: 'minVolumePace', value, label: `Allow ${value}x volume` });
  }
  if (spread != null && spread > rules.maxSpreadPct) {
    const value = Math.ceil(spread * 10) / 10;
    fails.push(`spread ${spread}% over ${rules.maxSpreadPct}%`);
    fixes.push({ key: 'maxSpreadPct', value, label: `Allow ${value}% spread` });
  }
  if (coverage != null && coverage < 2) fails.push(`fees eat it (coverage ${coverage}x)`);
  if (tooBig) fails.push('last size was too big');
  if (move == null && pace == null && spread == null) fails.push('scan has no numbers yet');
  let score = 0;
  if (move != null) score += move >= rules.min24hMove && move <= 20 ? move : -Math.abs(move);
  if (pace != null) score += pace >= rules.minVolumePace ? pace * 10 : -(rules.minVolumePace - pace) * 20;
  if (spread != null) score -= Math.max(0, spread - rules.maxSpreadPct) * 8;
  if (coverage != null && coverage < 2) score -= 30;
  if (fails.length === 0 && (move != null || pace != null || spread != null)) score += 50;
  return {
    token: row.token || '?',
    move, pace, spread, coverage, fails, fixes, score,
    pass: fails.length === 0 && (move != null || pace != null || spread != null),
  };
}


const BUY_LABELS = ['Poor Buy', 'Weak', 'Fair', 'Good', 'Good Buy'];

type Advice = {
  token: string;
  min24hMove: number;
  minVolumePace: number;
  maxSpreadPct: number;
  rating: number;
  label: string;
  reason: string;
};

function suggestRules(rows: { token: string; move: number | null; pace: number | null; spread: number | null; fails: string[]; score: number }[], rules: ScoreRules): Advice | null {
  if (!rows.length) return null;
  const clean = rows.filter(r => (r.move == null || r.move >= 0) && !r.fails.some(f => f.includes('fees') || f.includes('too big')));
  const pool = (clean.length ? clean : rows).slice().sort((a, b) => (b.move ?? -100) - (a.move ?? -100) || b.score - a.score);
  const best = pool[0];
  let min24hMove = rules.min24hMove;
  let minVolumePace = rules.minVolumePace;
  let maxSpreadPct = rules.maxSpreadPct;
  if (best.move != null && best.move < min24hMove) min24hMove = Math.max(0, Math.floor(best.move * 10) / 10);
  if (best.pace != null && best.pace < minVolumePace) minVolumePace = Math.max(0.2, Math.floor(best.pace * 10) / 10);
  if (best.spread != null && best.spread > maxSpreadPct) maxSpreadPct = Math.min(4, Math.ceil(best.spread * 10) / 10);
  const pass = (best.move == null || (best.move >= min24hMove && best.move <= 20))
    && (best.pace == null || best.pace >= minVolumePace)
    && (best.spread == null || best.spread <= maxSpreadPct);
  let rating = 3;
  if (best.move != null && best.move < 0) rating = 1;
  else if (!pass) rating = 2;
  else if ((best.move ?? 0) >= 5) rating = 5;
  else if ((best.move ?? 0) >= 2) rating = 4;
  const labels = ['Poor Buy', 'Weak', 'Fair', 'Good', 'Good Buy'];
  return {
    token: best.token,
    min24hMove, minVolumePace, maxSpreadPct, rating,
    label: labels[rating - 1],
    reason: `${best.token}: min move ${min24hMove}%, min volume ${minVolumePace}x, max spread ${maxSpreadPct}%`,
  };
}

const WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';
const PROCEEDS = 'rDBKBf4sZ1gfkZ82jzKHzjVhssnEcNcesw';

function currencyCode(c: string) {
  return decodeCurrency(c);
}
const PREF_KEY = 'dcp-trading-prefs';

function loadPrefs() {
  if (typeof window === 'undefined') return { notificationsEnabled: false };
  try {
    const raw = localStorage.getItem(PREF_KEY);
    return raw ? JSON.parse(raw) : { notificationsEnabled: false };
  } catch {
    return { notificationsEnabled: false };
  }
}

function savePrefs(p: any) {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch {}
}

export function TradingDeskPanel() {
  const [goal, setGoal] = useState(20);
  const [riskLevel, setRiskLevel] = useState(3);
  const [intervalMin, setIntervalMin] = useState(30);
  const [mode, setMode] = useState<'auto' | 'exits' | 'paused'>('auto');
  const [switches, setSwitches] = useState({ bot: true, app: false });
  const [sweepPct, setSweepPct] = useState(50);
  const [floorXrp, setFloorXrp] = useState(1000);
  const [drawdownLift, setDrawdownLift] = useState(1000);
  const [rules, setRules] = useState<ScoreRules>({ maxDrawdownPct: 12, minVolumePace: 1.0, min24hMove: 3, maxSpreadPct: 2.5 });
  const [sweepLocked, setSweepLocked] = useState(false);
  const [floorLocked, setFloorLocked] = useState(false);
  const [dailyLossLimit, setDailyLossLimit] = useState(8);
  const [status, setStatus] = useState<any>(null);
  const [signLink, setSignLink] = useState<any>(null);
  const [preparing, setPreparing] = useState(false);
  const [sellingKeys, setSellingKeys] = useState<Record<string, boolean>>({});
  const [chart, setChart] = useState<any>(null);
  const [sweeping, setSweeping] = useState(false);
  const [showWallet, setShowWallet] = useState(false);
  const [copied, setCopied] = useState(false);
  const [positions, setPositions] = useState<any[]>([]);
  const [lines, setLines] = useState<any[]>([]);
  const [recentTx, setRecentTx] = useState<any[]>([]);
  const [scanReasons, setScanReasons] = useState<any[]>([]);
  const [lineSuggestions, setLineSuggestions] = useState<any[]>([]);
  const [showAllScans, setShowAllScans] = useState(false);
  const [events, setEvents] = useState<string[]>(['Panel loaded']);
  const [lastAction, setLastAction] = useState<string>('');
  const [buyNote, setBuyNote] = useState('');
  const [pnlMode, setPnlMode] = useState<'xrp' | 'pct'>('xrp');
  const [showUsd, setShowUsd] = useState(false);
  const [xrpUsd, setXrpUsd] = useState<number | null>(null);
  const [agreement, setAgreement] = useState<any>(null);
  const [expirySec, setExpirySec] = useState<number | null>(null);
  const [notifEnabled, setNotifEnabled] = useState(false);
  const [notifNote, setNotifNote] = useState('');
  const [goalLocked, setGoalLocked] = useState(false);
  const [riskLocked, setRiskLocked] = useState(false);
  const [controlsLocked, setControlsLocked] = useState(false);
  const [suggestion, setSuggestion] = useState<any>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [aiAdvice, setAiAdvice] = useState<Advice | null>(null);
  const [dismissed, setDismissed] = useState<{ token: string; at: string }[]>([]);
  const [vote, setVote] = useState('');
  const [scanning, setScanning] = useState(false);
  const [ledgerLive, setLedgerLive] = useState(false);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const ledgerRef = useRef<{ on: boolean; balance?: number; spendable?: number; reserve?: number }>({ on: false });
  const [nextScan, setNextScan] = useState<string | null>(null);
  const [proceedsBalance, setProceedsBalance] = useState<number | null>(null);
  const [sweptTotal, setSweptTotal] = useState<number | null>(null);
  const [proceedsLast, setProceedsLast] = useState<{amount?: number; day?: string} | null>(null);
  const [proceedsChoice, setProceedsChoice] = useState<string>('');
  const [rollbackNote, setRollbackNote] = useState('');
  const lastSignUrl = useRef<string | null>(null);

  const [open, setOpen] = useState({
    controls: false,
    scan: false,
    holdings: true,
    tx: false,
    events: false,
  });

  const riskLabels = ['', 'Preserve', 'Low', 'Balanced', 'High', 'Aggressive'];

  useEffect(() => {
    const apply = (p: any) => {
      if (p.goalXrp != null) setGoal(p.goalXrp);
      if (p.riskLevel != null) setRiskLevel(p.riskLevel);
      if (p.intervalMin != null) setIntervalMin(p.intervalMin);
      if (p.dailyLossLimitXrp != null) setDailyLossLimit(p.dailyLossLimitXrp);
      if (p.maxDrawdownPct != null) setRules(r => ({ ...r, maxDrawdownPct: p.maxDrawdownPct }));
      if (p.minVolumePace != null) setRules(r => ({ ...r, minVolumePace: p.minVolumePace }));
      if (p.min24hMove != null) setRules(r => ({ ...r, min24hMove: p.min24hMove }));
      if (p.maxSpreadPct != null) setRules(r => ({ ...r, maxSpreadPct: p.maxSpreadPct }));
      if (p.notificationsEnabled && 'Notification' in window && Notification.permission === 'granted') {
        setNotifEnabled(true);
      }
      if (typeof p.goalLocked === 'boolean') setGoalLocked(p.goalLocked);
      if (typeof p.riskLocked === 'boolean') setRiskLocked(p.riskLocked);
      if (p.sweepPct != null) setSweepPct(p.sweepPct);
      if (p.floorXrp != null) setFloorXrp(p.floorXrp);
      if (typeof p.sweepLocked === 'boolean') setSweepLocked(p.sweepLocked);
      if (typeof p.floorLocked === 'boolean') setFloorLocked(p.floorLocked);
      if (typeof p.controlsLocked === 'boolean') setControlsLocked(p.controlsLocked);
      else if (p.goalLocked && p.riskLocked && p.sweepLocked && p.floorLocked) setControlsLocked(true);
      savePrefs(p);
    };

    const local = loadPrefs();
    apply(local);

    const token = adminSessionToken();
    fetch('/api/v1/user/preferences', { headers: { authorization: 'Bearer ' + token } })
      .then(r => r.ok ? r.json() : null)
      .then(server => { if (server) apply(server); })
      .catch(() => {})
      .finally(() => setPrefsLoaded(true));
  }, []);

  const playChime = () => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
      osc.start();
      osc.stop(ctx.currentTime + 0.4);
    } catch {}
  };

  const lastNotif = useRef<string>('');
  const pushEndpoint = useRef<string>('');
  const applyPositionsRef = useRef<(next: any[]) => void>(() => {});
  const notify = (title: string, body: string) => {
    const key = title + '|' + body;
    if (lastNotif.current === key) return;
    try {
      const hist = JSON.parse(localStorage.getItem('dcp-notifs') || '[]');
      if (hist[0] && hist[0].title === title && hist[0].body === body) {
        lastNotif.current = key;
        return;
      }
      lastNotif.current = key;
      hist.unshift({ title, body, at: new Date().toISOString() });
      localStorage.setItem('dcp-notifs', JSON.stringify(hist.slice(0, 50)));
    } catch {
      lastNotif.current = key;
    }
    playChime();
    const token = adminSessionToken();
    fetch('/api/v1/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ title, body, endpoint: pushEndpoint.current || undefined }),
    }).catch(() => {});
    if (notifEnabled && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body, icon: '/brand/cropped-dcp-icon-192x192.png' });
    }
  };


  const sendPlayback = (override?: any) => {
    const token = adminSessionToken();
    const snapshot = {
      type: 'playback',
      mode,
      riskLevel,
      goalXrp: goal,
      sweepPct,
      floorXrp,
      dailyLossLimitXrp: dailyLossLimit,
      intervalMin,
      controlsLocked,
      drawdownLiftXrp: drawdownLift,
      riskLocked: false,
      riskAuthority: 'desk',
      rules,
      at: new Date().toISOString(),
      ...override,
    };
    fetch('/api/v1/trading/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(snapshot),
    }).catch(() => {});
  };


  const saveToServer = (partial: any) => {
    const token = adminSessionToken();
    fetch('/api/v1/user/preferences', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(partial),
    }).catch(() => {});
  };

  const enableNotifs = async () => {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      setNotifNote('This browser cannot send phone alerts.');
      return;
    }
    setNotifNote('Registering this phone…');
    try {
      const phone = await subscribePhone();
      if (phone.ok) pushEndpoint.current = phone.endpoint;
      const enabled = phone.ok || Notification.permission === 'granted';
      setNotifEnabled(enabled);
      const p = { ...loadPrefs(), notificationsEnabled: enabled };
      savePrefs(p);
      saveToServer({ notificationsEnabled: enabled });
      setNotifNote(phone.ok ? 'This phone will get alerts.' : (phone.reason || 'Notifications were blocked.'));
    } catch (err) {
      setNotifNote(err instanceof Error ? err.message : 'Could not register this phone.');
    }
  };

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('adminToken') || '' : '';
    fetch('/api/v1/trading/suggestions', { headers: { authorization: 'Bearer ' + token } })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.current) setSuggestion(d.current); })
      .catch(() => {});
  }, []);

  const requestSuggestion = async () => {
    setSuggesting(true);
    const token = adminSessionToken();
    try {
      const ai = await fetch('/api/v1/trading/ai-suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify({ mode, riskLevel, intervalMin, balance: status?.balance, reasons: scanReasons.slice(0, 5), rules }),
      }).then(r => r.json());
      if (ai.suggestion) {
        const s = ai.suggestion;
        const rating = Math.max(1, Math.min(5, Number(s.rating) || 3));
        setAiAdvice({
          token: String(s.token || ''),
          min24hMove: Number.isFinite(Number(s.min24hMove)) ? Number(s.min24hMove) : rules.min24hMove,
          minVolumePace: Number.isFinite(Number(s.minVolumePace)) ? Number(s.minVolumePace) : rules.minVolumePace,
          maxSpreadPct: Number.isFinite(Number(s.maxSpreadPct)) ? Number(s.maxSpreadPct) : rules.maxSpreadPct,
          rating,
          label: BUY_LABELS[rating - 1],
          reason: s.reason || 'AI suggestion',
        });
        setVote('');
        const res = await fetch('/api/v1/trading/suggestions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
          body: JSON.stringify({
            mode: s.mode || mode,
            riskLevel: s.riskLevel ?? riskLevel,
            intervalMin: s.intervalMin ?? intervalMin,
            reason: s.reason || 'AI suggestion',
            market: { token: s.token, min24hMove: s.min24hMove, minVolumePace: s.minVolumePace, maxSpreadPct: s.maxSpreadPct, rating, label: BUY_LABELS[rating - 1] },
          }),
        });
        if (res.ok) setSuggestion(await res.json());
      }
    } catch {}
    setSuggesting(false);
  };

  
  const decide = async (decision: 'accepted' | 'denied') => {
    if (!suggestion) return;
    const token = localStorage.getItem('adminToken') || '';
    await fetch('/api/v1/trading/suggestions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ id: suggestion.id, decision }),
    });
    if (decision === 'accepted' && !controlsLocked) {
      if (suggestion.riskLevel) { setRiskLevel(suggestion.riskLevel); postControl('risk_level', suggestion.riskLevel); saveToServer({ riskLevel: suggestion.riskLevel }); }
      if (suggestion.intervalMin) { setIntervalMin(suggestion.intervalMin); postControl('interval_min', suggestion.intervalMin); saveToServer({ intervalMin: suggestion.intervalMin }); }
    }
    setSuggestion(null);
  };

  useEffect(() => {
    const load = async () => {
      setScanning(true);
      const statusToken = adminSessionToken();
      const s = await fetch('/api/v1/trading/status', {
        headers: { authorization: 'Bearer ' + statusToken },
      }).then(r => r.ok ? r.json() : null).catch(() => null);
      if (!prefsLoaded && s?.goal?.target_xrp != null) setGoal(Number(s.goal.target_xrp));
      if (!prefsLoaded && s?.risk_level != null) setRiskLevel(Number(s.risk_level));
      if (s && s.balance != null) setStatus((prev: any) => {
        const live = ledgerRef.current;
        if (!live.on || live.balance == null) return s;
        return { ...s, balance: live.balance, spendable: live.spendable, reserve_xrp: live.reserve, total_wallet_value_xrp: live.balance, total_xrp_balance: live.balance, xrp_balance: live.balance, spendable_xrp: live.spendable };
      });

      const deskHeaders = { authorization: 'Bearer ' + adminSessionToken() };
      const link = await fetch('/api/v1/trading/latest-sign', { headers: deskHeaders }).then(r => r.json()).catch(() => null);
      if (link?.url && link.url !== lastSignUrl.current) {
        lastSignUrl.current = link.url;
        setSignLink(link);
        notify('New sign request', link.label || 'Tap to open in Xaman');
        if (link.expires) setExpirySec(Math.max(0, Math.floor((new Date(link.expires).getTime() - Date.now()) / 1000)));
      } else if (link?.url) setSignLink(link);

      const pos = await fetch('/api/v1/trading/positions', { headers: deskHeaders }).then(r => r.json()).catch(() => null);
      if (Array.isArray(pos)) applyPositionsRef.current(pos);
      const ln = await fetch('/api/v1/trading/lines', { headers: deskHeaders }).then(r => r.json()).catch(() => []);
      if (Array.isArray(ln) && !ledgerRef.current.on) setLines(ln);

      const txs = await fetch('/api/v1/trading/transactions', { headers: deskHeaders }).then(r => r.json()).catch(() => []);
      setRecentTx(Array.isArray(txs) ? txs : []);

      const reasons = await fetch('/api/v1/trading/scan-reasons', { headers: deskHeaders }).then(r => r.json()).catch(() => []);
      setScanReasons(Array.isArray(reasons) ? reasons : []);
      const token = adminSessionToken();
      const sweep = await fetch('/api/v1/trading/sweep', { headers: { authorization: 'Bearer ' + token } }).then(r => r.ok ? r.json() : null).catch(() => null);
      if (sweep) {
        const stamp = sweep.lastAmount != null ? String(sweep.lastAmount) + '|' + String(sweep.lastDay || '') : '';
        let seen = '';
        try { seen = localStorage.getItem('dcp-sweep-seen') || ''; } catch {}
        if (stamp && !seen) {
          try { localStorage.setItem('dcp-sweep-seen', stamp); } catch {}
        } else if (stamp && stamp !== seen) {
          try { localStorage.setItem('dcp-sweep-seen', stamp); } catch {}
          notify('Sweep completed', sweep.lastAmount + ' XRP swept');
        }
        if (!ledgerRef.current.on && sweep.proceedsBalance != null) setProceedsBalance(Number(sweep.proceedsBalance));
        if (sweep.sweptTotal != null) setSweptTotal(Number(sweep.sweptTotal));
        setProceedsLast(sweep.lastAmount != null ? { amount: sweep.lastAmount, day: sweep.lastDay } : null);
        if (sweep.proceedsChoice?.choice) setProceedsChoice(sweep.proceedsChoice.choice);
      }
      const scan = await fetch('/api/v1/trading/scan', { headers: { authorization: 'Bearer ' + token } }).then(r => r.ok ? r.json() : null).catch(() => null);
      if (scan?.nextScanAt) setNextScan(scan.nextScanAt);
      else if (scan?.due) setNextScan(null);
      setScanning(false);
    };
    load();
    const id = setInterval(load, 30000);
    const tick = setInterval(() => setExpirySec(s => s != null && s > 0 ? s - 1 : s), 1000);
    return () => { clearInterval(id); clearInterval(tick); };
  }, [notifEnabled]);

  useEffect(() => {
    const reserves = { base: 1, inc: 0.2 };
    let ws: WebSocket | null = null;
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = (socket: WebSocket) => {
      socket.send(JSON.stringify({ command: 'account_info', account: WALLET, ledger_index: 'validated' }));
      socket.send(JSON.stringify({ command: 'account_info', account: PROCEEDS, ledger_index: 'validated' }));
      socket.send(JSON.stringify({ command: 'account_lines', account: WALLET, ledger_index: 'validated', limit: 400 }));
    };
    const applyBalance = (account: string, drops: number, owners: number) => {
      const bal = drops / 1e6;
      if (account === PROCEEDS) { setProceedsBalance(bal); return; }
      if (account !== WALLET) return;
      const reserve = reserves.base + reserves.inc * owners;
      const spendable = Math.max(0, bal - reserve);
      ledgerRef.current = { on: true, balance: bal, spendable, reserve };
      setLedgerLive(true);
      setStatus((prev: any) => ({ ...(prev || {}), balance: bal, spendable, reserve_xrp: reserve, total_wallet_value_xrp: bal, total_xrp_balance: bal, xrp_balance: bal, spendable_xrp: spendable }));
    };
    const open = () => {
      if (closed) return;
      ws = new WebSocket('wss://xrplcluster.com');
      ws.onopen = () => {
        ws?.send(JSON.stringify({ command: 'subscribe', accounts: [WALLET, PROCEEDS] }));
        ws?.send(JSON.stringify({ command: 'server_info' }));
        if (ws) ask(ws);
      };
      ws.onmessage = (ev) => {
        let msg: any;
        try { msg = JSON.parse(ev.data); } catch { return; }
        const ledger = msg.result?.info?.validated_ledger;
        if (ledger?.reserve_base_xrp != null) {
          reserves.base = Number(ledger.reserve_base_xrp);
          reserves.inc = Number(ledger.reserve_inc_xrp);
        }
        const account = msg.result?.account_data;
        if (account?.Balance != null) applyBalance(account.Account, Number(account.Balance), Number(account.OwnerCount || 0));
        if (Array.isArray(msg.result?.lines)) {
          setLines(msg.result.lines.map((l: any) => ({ token: currencyCode(String(l.currency || '')), amount: l.balance, issuer: l.account })));
        }
        if (msg.type === 'transaction' && ws?.readyState === WebSocket.OPEN) ask(ws);
      };
      ws.onclose = () => {
        ledgerRef.current = { ...ledgerRef.current, on: false };
        if (!closed) timer = setTimeout(open, 2000);
        if (!closed) setTimeout(() => { if (!ledgerRef.current.on) setLedgerLive(false); }, 8000);
      };
      ws.onerror = () => ws?.close();
    };
    open();
    return () => { closed = true; clearTimeout(timer); ws?.close(); };
  }, []);

  useEffect(() => {
    let closed = false;
    let es: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout>;
    const open = () => {
      if (closed) return;
      const token = adminSessionToken();
      es = new EventSource('/api/v1/trading/live?token=' + encodeURIComponent(token));
      es.addEventListener('book', (ev) => {
        const data = JSON.parse((ev as MessageEvent).data);
        if (data.status?.risk_level != null && !prefsLoaded) setRiskLevel(Number(data.status.risk_level));
        if (data.status?.goal?.target_xrp != null && !prefsLoaded) setGoal(Number(data.status.goal.target_xrp));
        if (data.status) {
          setStatus((prev: any) => {
            const live = ledgerRef.current;
            if (!live.on || live.balance == null) return { ...(prev || {}), ...data.status };
            return { ...data.status, balance: live.balance, spendable: live.spendable, reserve_xrp: live.reserve, total_wallet_value_xrp: live.balance, total_xrp_balance: live.balance, xrp_balance: live.balance, spendable_xrp: live.spendable };
          });
        }
        if (Array.isArray(data.reasons) && data.reasons.length) setScanReasons(data.reasons);
        if (Array.isArray(data.positions)) applyPositionsRef.current(data.positions);
      });
      const again = (wait: number) => { es?.close(); if (!closed) timer = setTimeout(open, wait); };
      es.addEventListener('end', () => again(300));
      es.onerror = () => again(2000);
    };
    open();
    return () => { closed = true; clearTimeout(timer); es?.close(); };
  }, []);

  useEffect(() => {
    let stop = false;
    const load = () => {
      const token = adminSessionToken();
      const q = `minMove=${encodeURIComponent(rules.min24hMove)}&minPace=${encodeURIComponent(rules.minVolumePace)}`;
      fetch('/api/v1/trading/prices?' + q, { headers: { authorization: 'Bearer ' + token } })
        .then(r => r.ok ? r.json() : null)
        .then(data => { if (!stop && Array.isArray(data?.suggestions)) setLineSuggestions(data.suggestions); })
        .catch(() => {});
    };
    load();
    const id = setInterval(load, 60000);
    return () => { stop = true; clearInterval(id); };
  }, [rules.min24hMove, rules.minVolumePace]);

  const postControl = async (action: string, value: any, extra?: Record<string, any>) => {
    const token = adminSessionToken();
    const res = await fetch('/api/v1/trading/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ action, value, ...extra }),
    });
    const ok = res.ok;
    const label = `${new Date().toLocaleTimeString()} ${action}${ok ? ' sent' : ' failed'}`;
    setLastAction(label);
    setEvents(e => [label, ...e].slice(0, 15));
    return res;
  };

  const sellPosition = async (position: DeskPosition, action: SellAction) => {
    const req = sellRequestFor(position, action);
    if (!req) return;
    const key = positionKey(position);
    setSellingKeys((prev) => ({ ...prev, [key]: true }));
    try {
      await postControl(req.action, req.value, req.extra);
      if (action === 'sell') {
        setBuyNote(`Sell ${req.value} sent to the bot.`);
        notify('Sell sent', req.value);
      }
    } finally {
      setSellingKeys((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const queueBuy = async (symbol?: string) => {
    setPreparing(true);
    setBuyNote(symbol ? `Checking ${symbol} against the desk and the bot…` : 'Checking the book…');
    const token = adminSessionToken();
    try {
      const res = await fetch('/api/v1/trading/auto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify(symbol ? { token: symbol } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBuyNote(data.error || `Buy failed (${res.status})`);
        return;
      }
      if (data.bought && data.trade?.hash) {
        setBuyNote(`Bought ${data.trade.token} for ${data.trade.xrp} XRP. ${data.trade.hash}`);
        setLastAction(`${new Date().toLocaleTimeString()} bought ${data.trade.token}`);
        notify('Buy sent', `${data.trade.token} · ${data.trade.xrp} XRP`);
        return;
      }
      const why = data.reason || 'Nothing passed both checks.';
      setBuyNote(symbol ? `${symbol} was not bought. ${why}` : why);
      setLastAction(`${new Date().toLocaleTimeString()} no buy`);
      notify('No buy', why);
    } catch {
      setBuyNote('Buy did not reach the server.');
    } finally {
      setPreparing(false);
    }
  };



  const scanKey = scanReasons.map((r: any) => `${r.token}:${String(r.reason || '').slice(0, 48)}`).join('|');
  useEffect(() => {
    if (!scanKey) return;
    let cancel = false;
    const held = new Set<string>();
    for (const row of positions) if (Math.abs(Number(row?.amount)) > 0) held.add(String(row.token || '').toUpperCase());
    for (const row of lines) {
      const token = String(row?.token || '').toUpperCase();
      if (token && token !== 'XRP' && Math.abs(Number(row?.amount)) > 0) held.add(token);
    }
    const hidden = new Set(dismissed.map((row) => row.token.toUpperCase()));
    const scored = [...scanReasons].map(r => scoreToken(r, rules)).filter(r => !held.has(String(r.token || '').toUpperCase()) && !hidden.has(String(r.token || '').toUpperCase()));
    const local = suggestRules(scored, rules);
    if (!local) return;
    const token = adminSessionToken();
    fetch('/api/v1/trading/ai-suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({
        mode, riskLevel, intervalMin, balance: status?.balance, rules,
        reasons: scanReasons.filter((r: any) => !held.has(String(r.token || '').toUpperCase()) && !hidden.has(String(r.token || '').toUpperCase())).slice(0, 8),
        pick: { token: local.token, min24hMove: local.min24hMove, minVolumePace: local.minVolumePace, maxSpreadPct: local.maxSpreadPct },
      }),
    }).then(r => r.json()).then(ai => {
      if (cancel || !ai?.suggestion) return;
      const s = ai.suggestion;
      if (held.has(String(s.token || local.token).toUpperCase())) return;
      const rating = Math.max(1, Math.min(5, Number(s.rating) || local.rating));
      setAiAdvice({
        token: String(s.token || local.token),
        min24hMove: Math.max(0, Math.min(20, Number(s.min24hMove) || local.min24hMove)),
        minVolumePace: Math.max(0.2, Math.min(5, Number(s.minVolumePace) || local.minVolumePace)),
        maxSpreadPct: Math.max(0.5, Math.min(5, Number(s.maxSpreadPct) || local.maxSpreadPct)),
        rating,
        label: BUY_LABELS[rating - 1],
        reason: s.reason || local.reason,
      });
      setVote('');
    }).catch(() => {});
    return () => { cancel = true; };
  }, [scanKey, rules.min24hMove, rules.minVolumePace, rules.maxSpreadPct, positions, lines, dismissed]);

  useEffect(() => {
    const token = adminSessionToken();
    fetch('/api/v1/trading/dismissed', { headers: { authorization: 'Bearer ' + token } })
      .then((r) => r.ok ? r.json() : null)
      .then((d) => { if (Array.isArray(d?.names)) setDismissed(d.names); })
      .catch(() => {});
  }, []);

  const saveDismissed = async (body: { token?: string; undo?: boolean; clear?: boolean }) => {
    const token = adminSessionToken();
    const res = await fetch('/api/v1/trading/dismissed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (Array.isArray(data?.names)) setDismissed(data.names);
  };

  useEffect(() => {
    const token = adminSessionToken();
    fetch('/api/v1/trading/switches', { headers: { authorization: 'Bearer ' + token } })
      .then((r) => r.ok ? r.json() : null)
      .then((d) => { if (d && typeof d.bot === 'boolean') setSwitches({ bot: d.bot, app: d.app === true }); })
      .catch(() => {});
  }, []);

  const setSwitch = async (key: 'bot' | 'app', value: boolean) => {
    const next = { ...switches, [key]: value };
    setSwitches(next);
    const token = adminSessionToken();
    const res = await fetch('/api/v1/trading/switches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ [key]: value }),
    });
    const data = await res.json().catch(() => null);
    if (data && typeof data.bot === 'boolean') setSwitches({ bot: data.bot, app: data.app === true });
    notify(key === 'bot' ? 'Bot trading' : 'App trading', value ? 'On' : 'Off');
  };

  useEffect(() => {
    fetch('/api/v1/trading/xrp-usd', { headers: { authorization: 'Bearer ' + adminSessionToken() } }).then(r => r.json()).then(d => {
      const n = Number(d?.usd);
      if (n > 0) setXrpUsd(n);
    }).catch(() => {});
  }, []);

  const ruleKey = `${rules.min24hMove}|${rules.minVolumePace}|${rules.maxSpreadPct}|${riskLevel}|${mode}|${scanReasons.length}|${String(scanReasons[0]?.reason || '').slice(0, 48)}`;
  useEffect(() => {
    const token = adminSessionToken();
    fetch('/api/v1/trading/agreement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ action: 'compare', rules, riskLevel, mode }),
    }).then(r => r.ok ? r.json() : null).then(d => { if (d && d.bot) setAgreement(d); }).catch(() => {});
  }, [ruleKey]);

  const tellBot = async () => {
    const token = adminSessionToken();
    const res = await fetch('/api/v1/trading/agreement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ action: 'tell', rules, riskLevel, mode, intervalMin }),
    });
    const data = await res.json().catch(() => null);
    if (data) setAgreement(data);
    setBuyNote(res.ok ? 'Told the bot to use the desk rules. It has the numbers and a payload.' : 'The order did not reach the bot.');
  };

  const askBot = async () => {
    const token = adminSessionToken();
    const res = await fetch('/api/v1/trading/agreement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ action: 'ask', rules, riskLevel, mode, intervalMin }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) { setBuyNote('Could not ask the bot.'); return; }
    const adopt = data.adopt || {};
    const next = {
      ...rules,
      min24hMove: adopt.min24hMove ?? rules.min24hMove,
      minVolumePace: adopt.minVolumePace ?? rules.minVolumePace,
      maxSpreadPct: adopt.maxSpreadPct ?? rules.maxSpreadPct,
    };
    setRules(next);
    if (adopt.riskLevel != null) setRiskLevel(adopt.riskLevel);
    saveToServer({ min24hMove: next.min24hMove, minVolumePace: next.minVolumePace, maxSpreadPct: next.maxSpreadPct, riskLevel: adopt.riskLevel });
    sendPlayback({ rules: next, riskLevel: adopt.riskLevel ?? riskLevel, riskAuthority: 'bot' });
    setAgreement(data);
    setBuyNote('Desk copied the bot. Both sides now use the same limits.');
  };

  const toggleControls = () => {
    const next = !controlsLocked;
    setControlsLocked(next);
    setGoalLocked(next);
    setRiskLocked(next);
    setSweepLocked(next);
    setFloorLocked(next);
    const payload = { controlsLocked: next, goalLocked: next, riskLocked: next, sweepLocked: next, floorLocked: next, sweepPct, floorXrp, goal, riskLevel };
    savePrefs({ ...loadPrefs(), ...payload });
    saveToServer(payload);
    postControl('lock_controls', { locked: next });
  };

  const copyWallet = () => {
    navigator.clipboard.writeText(WALLET);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const rawPnl = status?.netPnl ?? 0.02;
  const feeEstimate = status?.totalFees ?? 0.0416;
  const pnl = status?.netPnlAfterFees ?? (rawPnl - feeEstimate);
  const progress = Math.min(100, Math.max(0, (pnl / goal) * 100));
  const pausedByRisk = pnl < -dailyLossLimit;

  const xrpBal = Number(status?.balance ?? status?.spendable ?? 0);
  const lineTokens = lines.filter(l => !positions.some(p => p.token === l.token) && Number(l.amount) !== 0).map(l => ({ token: l.token, amount: l.amount, valueXrp: '', pnl: '' }));
  const allTokens = [
    { token: 'XRP', amount: xrpBal ? xrpBal.toFixed(2) : '—', valueXrp: status?.spendable != null ? `spendable ${Number(status.spendable).toFixed(2)}` : '', pnl: '' },
    ...positions.map(p => ({ token: p.token, amount: p.amount, valueXrp: p.valueXrp ? `${p.valueXrp} XRP` : '', pnl: p.pnl ?? '' })),
    ...lineTokens,
  ];
  const totalValue = xrpBal + positions.reduce((s, p) => s + (Number(p.valueXrp) || 0), 0);

  const btn = "rounded-lg px-3 py-2 text-sm font-medium bg-cyan-500 text-white hover:bg-cyan-400 disabled:opacity-50";
  const btnSecondary = "rounded-lg px-3 py-2 text-sm font-medium bg-slate-700 text-cyan-100 hover:bg-slate-600";

  const Section = ({ id, title, children }: { id: keyof typeof open; title: string; children: ReactNode }) => (
    <div className="bg-black/30 backdrop-blur rounded-2xl mb-2 border border-cyan-900/40">
      <button onClick={() => setOpen(o => ({ ...o, [id]: !o[id] }))} className="w-full text-left px-4 py-3 text-base font-medium text-cyan-100 flex justify-between">
        {title} <span className="text-cyan-600">{open[id] ? '−' : '+'}</span>
      </button>
      {open[id] && <div className="px-4 pb-3 pt-1">{children}</div>}
    </div>
  );

  const visibleScans = showAllScans ? scanReasons : scanReasons.slice(0, 4);
  const money = (amount: number) => {
    const n = Number(amount);
    if (!Number.isFinite(n)) return '—';
    if (showUsd) return xrpUsd ? `$${(n * xrpUsd).toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '…';
    return `${n.toLocaleString(undefined, { maximumFractionDigits: 2 })} XRP`;
  };
  const holding = Number(status?.total_wallet_value_xrp ?? status?.balance ?? xrpBal);
  const reserve = Number(status?.reserve_xrp ?? (status?.balance != null && status?.spendable != null ? Number(status.balance) - Number(status.spendable) : NaN));
  const nextPayout = Math.max(0, xrpBal - Number(floorXrp || 0)) * (Number(sweepPct) || 0) / 100;
  const chooseProceeds = async (choice: 'leave' | 'rollback') => {
    const token = adminSessionToken();
    const res = await fetch('/api/v1/trading/sweep', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ action: 'proceeds_choice', choice, amount: choice === 'rollback' ? sweptTotal : proceedsBalance }),
    });
    const data = await res.json().catch(() => ({}));
    setProceedsChoice(choice);
    if (choice === 'leave') {
      setRollbackNote('');
      setBuyNote('Left in the fund.');
      return;
    }
    const back = data.rollback;
    setRollbackNote(back ? `Send ${Number(back.amount).toFixed(2)} XRP from the fund back to the trading wallet in Xaman. The trading key cannot pull it.` : 'Roll back did not get the amount.');
  };

  const sweepNow = async () => {
    setSweeping(true);
    const token = adminSessionToken();
    try {
      const res = await fetch('/api/v1/trading/sweep', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify({ confirm: 'SWEEP_PROCEEDS', now: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok && data.amount != null) {
        setProceedsLast({ amount: data.amount, day: 'today' });
        setBuyNote(`Swept ${data.amount} XRP to the proceeds wallet.`);
        notify('Sweep sent', data.amount + ' XRP');
      } else if (data.code === 'BELOW_MINIMUM') {
        setBuyNote(`Nothing to sweep. The sweep is ${sweepPct}% and that is ${data.amount ?? 0} XRP.`);
      } else if (data.code === 'KEY_NOT_AUTHORIZED') {
        setBuyNote('Sweep did not send. The trading key is not authorized.');
      } else if (data.code === 'ALREADY_SWEPT') {
        setBuyNote('Already swept today.');
      } else {
        setBuyNote(data.error || 'Sweep did not send.');
      }
    } catch {
      setBuyNote('Sweep did not reach the server.');
    } finally {
      setSweeping(false);
    }
  };

  const heldNames = new Set<string>();
  for (const row of positions) {
    if (Math.abs(Number(row?.amount)) > 0) heldNames.add(String(row.token || '').toUpperCase());
  }
  for (const row of lines) {
    const token = String(row?.token || '').toUpperCase();
    if (token && token !== 'XRP' && Math.abs(Number(row?.amount)) > 0) heldNames.add(token);
  }
  const openedLineKeys = new Set(lines.flatMap((row) => currencyKeys(String(row?.token || row?.currency || ''))));
  const openLineSuggestions = lineSuggestions.filter((row) => {
    const keys = currencyKeys(String(row?.token || ''));
    return keys.length > 0 && !keys.some((key) => openedLineKeys.has(key));
  });
  const scoredBook = scanReasons.map((r: any) => scoreToken(r, rules));
  const dismissedNames = new Set(dismissed.filter((row) => Date.now() - new Date(row.at).getTime() < 24 * 60 * 60 * 1000).map((row) => row.token.toUpperCase()));
  const openBook = scoredBook.filter((r) => !heldNames.has(String(r.token || '').toUpperCase()) && !dismissedNames.has(String(r.token || '').toUpperCase()));
  const passedBook = openBook.filter((r) => r.pass);
  const closest = [...openBook].sort((a, b) => a.fails.length - b.fails.length || (b.move ?? -999) - (a.move ?? -999))[0];
  const bookLine = !scoredBook.length
    ? 'No scan yet'
    : !openBook.length
      ? 'No new name. What you already hold is not suggested.'
    : passedBook.length
      ? `${passedBook.length} of ${openBook.length} passed. ${passedBook.map((r) => r.token).join(', ')} ready.`
      : `0 of ${openBook.length} passed. Closest is ${closest.token}${closest.move != null ? `, ${closest.move > 0 ? '+' : ''}${closest.move}%` : ''}.`;
  const shownConflicts = (agreement?.conflicts || []).filter((row: { field: string }) => {
    if (row.field !== 'Risk') return true;
    if (!prefsLoaded) return false;
    const confirmed = Number(status?.risk_level);
    return !(Number.isFinite(confirmed) && confirmed === Number(riskLevel));
  });

  applyPositionsRef.current = (next) => {
    if (!Array.isArray(next) || next.length === 0) return;
    setPositions((prev) => {
      const incoming = new Map(next.map((row) => [String(row?.token || '').toUpperCase(), row]));
      const lineBal = new Map(lines.map((row) => [String(row?.token || '').toUpperCase(), Math.abs(Number(row?.amount))]));
      const kept = prev.filter((row) => {
        const name = String(row?.token || '').toUpperCase();
        if (!name || incoming.has(name)) return false;
        if (lineBal.size > 0 && (!lineBal.has(name) || (lineBal.get(name) || 0) <= 0)) return false;
        return next.length < prev.length;
      });
      return [...incoming.values(), ...kept].sort((a, b) => String(a?.token || '').localeCompare(String(b?.token || '')));
    });
  };

  return (
    <div className="rounded-3xl p-5 mb-4 sm:mb-8 bg-gradient-to-b from-cyan-950 via-teal-950 to-slate-950 border border-cyan-800/30 shadow-xl">
      <TradeBanner txs={recentTx} />
      <div className="flex items-center justify-between mb-3">
        <div>
          <h2 className="text-2xl font-semibold text-white">Trading Desk</h2>
          <div className="text-xs text-cyan-200/80">More XRP. Buys must pass the desk. A loss is not sold unless the stop is hit.</div>
        </div>
        <button type="button" onClick={enableNotifs} className="rounded-lg px-3 py-2 text-sm font-medium bg-cyan-500 text-white">
          {notifEnabled ? 'Phone alerts on' : 'Turn on phone alerts'}
        </button>
      </div>
      {notifNote && <div className="text-sm text-cyan-100 mb-3">{notifNote}</div>}
      
      <div className="flex items-center gap-2 mb-4 text-base flex-wrap">
        <span className="text-cyan-300/70 whitespace-nowrap">Wallet</span>
        <code className="text-cyan-100 text-sm">{showWallet ? WALLET : WALLET.slice(0, 6) + '…' + WALLET.slice(-4)}</code>
        <button onClick={() => setShowWallet(!showWallet)} className="text-sm text-cyan-400">{showWallet ? 'Hide' : 'Reveal'}</button>
        <button onClick={copyWallet} className="text-sm text-cyan-400">{copied ? 'Copied' : 'Copy'}</button>
      </div>

      <div className="grid grid-cols-2 gap-3 mb-3">
        <div className="rounded-xl bg-black/40 border border-cyan-800/40 p-3">
          <div className="text-sm text-cyan-200">Net P&L</div>
          <button type="button" onClick={() => setPnlMode(m => m === 'xrp' ? 'pct' : 'xrp')} className="text-left">
            <div className={`text-4xl font-semibold whitespace-nowrap ${pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {pnlMode === 'xrp' ? <>{pnl >= 0 ? '+' : ''}{pnl.toFixed(2)}</> : <>{pnl >= 0 ? '+' : ''}{progress.toFixed(1)}%</>}
            </div>
          </button>
          <div className="text-sm text-cyan-200/80 mt-1">Goal {goal} · {pnlMode === 'xrp' ? `${progress.toFixed(0)}%` : `${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)} XRP`}</div>
        </div>
        <div className="rounded-xl bg-black/40 border border-cyan-800/40 p-3">
          <div className="text-sm text-cyan-200">Next payout</div>
          <div className="text-4xl font-semibold text-white whitespace-nowrap">{money(nextPayout).replace(' XRP', '')}</div>
          <div className="text-sm text-cyan-200/80 mt-1">{proceedsLast?.amount != null ? `Last sweep ${proceedsLast.amount}` : 'Nothing swept yet'}</div>
          <button type="button" disabled={sweeping} onClick={sweepNow} className="mt-2 rounded-lg px-3 py-2 text-sm font-medium bg-cyan-400 text-slate-950 disabled:opacity-50">
            {sweeping ? 'Sweeping…' : 'Sweep now'}
          </button>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 mb-3">
        {([['Holding', holding], ['Reserve', reserve], ['Proceeds', proceedsBalance ?? NaN]] as [string, number][]).map(([label, amount]) => (
          <div key={label} className="rounded-xl bg-black/30 border border-cyan-900/40 px-2 py-2">
            <div className="flex items-center justify-between gap-1">
              <div className="text-xs text-cyan-200/70">{label}</div>
              {label === 'Holding' ? <button type="button" onClick={() => setChart({ token: 'XRP' })} className="text-xs text-cyan-300">Chart</button> : null}
            </div>
            <div className="text-lg font-semibold text-white mt-1">{money(amount)}</div>
          </div>
        ))}
      </div>

      {openTradePositions(positions).map((p) => {
        const tradePnl = Number(p.pnl);
        const down = Number.isFinite(tradePnl) && tradePnl < 0;
        const exitAt = p.time_stop_utc ? new Date(p.time_stop_utc).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
        const cardKey = positionKey(p);
        const cardToken = positionToken(p);
        const selling = isSellPending(sellingKeys, p);
        return (
          <div key={cardKey} className="rounded-xl border border-cyan-900/40 bg-black/30 px-3 py-3 mb-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs tracking-widest text-cyan-300">OPEN</div>
                <div className="text-xl font-semibold text-white">{cardToken}</div>
              </div>
              <div className={`text-xl font-semibold ${down ? 'text-red-300' : 'text-emerald-400'}`}>
                {Number.isFinite(tradePnl) ? `${tradePnl >= 0 ? '+' : ''}${tradePnl.toFixed(2)} XRP` : '—'}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 mt-2 text-sm text-cyan-100">
              <div>Now {money(Number(p.valueXrp))}</div>
              <div>Cost {money(Number(p.cost_basis_xrp))}</div>
              <div>Stop {p.stop_loss_price != null ? Number(p.stop_loss_price).toPrecision(4) : '—'}</div>
              <div>Target {p.take_profit_price != null ? Number(p.take_profit_price).toPrecision(4) : '—'}</div>
            </div>
            {exitAt && <div className="text-xs text-cyan-200/70 mt-2">Timer {exitAt}. A loss is held unless the stop is hit.</div>}
            <div className="flex flex-wrap gap-2 mt-3">
              <button type="button" onClick={() => setChart(p)} className={btnSecondary}>Chart</button>
              <button
                type="button"
                data-token={cardToken}
                data-position-key={cardKey}
                disabled={selling}
                onClick={() => { void sellPosition(p, 'sell'); }}
                className={btn}
              >
                {selling ? `Selling ${cardToken}…` : `Sell ${cardToken}`}
              </button>
            </div>
          </div>
        );
      })}

      {chart ? (
        <CoinChart
          token={String(chart.token || '')}
          issuer={chart.issuer}
          pnl={Number.isFinite(Number(chart.pnl)) ? Number(chart.pnl) : null}
          entry={Number(chart.entry_price_xrp) > 0 ? Number(chart.entry_price_xrp) : null}
          stop={Number(chart.stop_loss_price) > 0 ? Number(chart.stop_loss_price) : null}
          target={Number(chart.take_profit_price) > 0 ? Number(chart.take_profit_price) : null}
          onClose={() => setChart(null)}
        />
      ) : null}
      <div className="flex items-center justify-between mb-4 text-sm">
        <div className="flex items-center gap-2 text-cyan-200">
          <span className={`inline-block w-2 h-2 rounded-full ${ledgerLive ? 'bg-cyan-400 animate-pulse' : 'bg-cyan-700'}`} />
          <span>{switches.bot ? 'Bot on' : 'Bot off'} · {switches.app ? 'App on' : 'App off'}{pausedByRisk ? ' · daily loss pause' : ''} · {ledgerLive ? 'Ledger live' : 'Connecting…'}</span>
        </div>
        <button type="button" onClick={() => setShowUsd(v => !v)} className="text-cyan-300" aria-label={showUsd ? 'Show amounts in XRP' : 'Show amounts in USD'}>{showUsd ? 'USD' : 'XRP'}</button>
      </div>
      <div className="text-sm text-cyan-100 mb-4">{bookLine}</div>
      {openLineSuggestions.length > 0 && (
        <div className="rounded-xl border border-amber-400/50 bg-amber-950/30 px-3 py-3 mb-3">
          <div className="text-xs tracking-widest text-amber-200">OPEN A LINE</div>
          {openLineSuggestions.map((row) => (
            <div key={row.token} className="mt-2">
              <div className="text-lg font-semibold text-white">{row.token}</div>
              <div className="text-sm text-amber-100">{row.reason}</div>
            </div>
          ))}
          <a href="/admin/settings" className="inline-block mt-3 rounded-lg px-3 py-2 text-sm font-medium bg-amber-400 text-slate-950">Review in Settings</a>
        </div>
      )}

      <div className="rounded-xl border border-cyan-900/40 bg-black/30 px-3 py-3 mb-3">
        <div className="text-xs tracking-widest text-cyan-300">WALLET HOLDINGS</div>
        <div className="mt-3 space-y-2">
          {allTokens.map((p) => (
            <div key={p.token} className="rounded-xl border border-cyan-950 px-3 py-2">
              <div className="flex justify-between text-sm">
                <span className="text-cyan-200">{p.token}</span>
                <span className="text-white">{p.token === 'XRP' && showUsd && xrpUsd && Number(p.amount) ? `$${(Number(p.amount) * xrpUsd).toLocaleString(undefined, { maximumFractionDigits: 2 })}` : p.amount}</span>
              </div>
              {(p.valueXrp || p.pnl) && (
                <div className="flex justify-between text-cyan-200/60 text-xs mt-1">
                  <span>{p.valueXrp}</span>
                  <span>{p.pnl}</span>
                </div>
              )}
              {p.token !== 'XRP' && Number(p.amount) > 0 && (() => {
                const held = positions.find((row) => positionToken(row).toUpperCase() === String(p.token || '').toUpperCase());
                if (held && !isOpenTradePosition(held)) return null;
                const target = held || p;
                const selling = isSellPending(sellingKeys, target);
                return (
                  <div className="mt-1">
                    <button
                      type="button"
                      data-token={positionToken(target)}
                      disabled={selling}
                      onClick={() => { void sellPosition(target, 'sell_now'); }}
                      className="text-red-400 mr-3 text-sm disabled:opacity-50"
                    >
                      {selling ? 'Selling…' : 'Sell'}
                    </button>
                    <button onClick={() => postControl('move_stop_be', positionToken(target))} className="text-cyan-400 text-sm">BE</button>
                  </div>
                );
              })()}
            </div>
          ))}
        </div>
      </div>
      {shownConflicts.length > 0 && (
        <div className="mb-3 rounded-xl border border-amber-400/50 bg-amber-950/30 px-3 py-3">
          <div className="text-xs tracking-widest text-amber-200">DESK AND BOT DISAGREE</div>
          {shownConflicts.map((c: { field: string; desk: string; bot: string }) => (
            <div key={c.field} className="text-sm text-amber-50 mt-1">{c.field}: desk {c.desk} · bot {c.bot}</div>
          ))}
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" onClick={tellBot} className={btn}>Tell the bot</button>
            <button type="button" onClick={askBot} className={btnSecondary}>Ask the bot</button>
          </div>
          <div className="text-xs text-amber-100/70 mt-2">Buys use the stricter number, so the looser one cannot spend XRP. Tell the bot sends the desk. Ask the bot copies its number here.</div>
        </div>
      )}
      {prefsLoaded && agreement && shownConflicts.length === 0 && (
        <div className="mb-3 text-sm text-emerald-300">Desk and bot are using the same rules.</div>
      )}
      <div className="flex flex-wrap gap-2 mb-3">
        <button type="button" onClick={() => setSwitch('bot', !switches.bot)} className={switches.bot ? btn : btnSecondary}>Bot {switches.bot ? 'on' : 'off'}</button>
        <button type="button" onClick={() => setSwitch('app', !switches.app)} className={switches.app ? btn : btnSecondary}>App {switches.app ? 'on' : 'off'}</button>
      </div>
      <div className="flex flex-wrap gap-2 mb-3">
        <button onClick={() => { setMode('auto'); postControl('mode', 'auto'); sendPlayback({ mode: 'auto' }); notify('Mode changed', 'Auto trading enabled'); }} className={mode==='auto'?btn:btnSecondary} disabled={pausedByRisk || !switches.app}>Auto</button>
        <button onClick={() => { setMode('exits'); postControl('mode', 'exits'); sendPlayback({ mode: 'exits' }); notify('Mode changed', 'Exits only'); }} className={mode==='exits'?btn:btnSecondary}>Exits</button>
        <button onClick={() => { setMode('paused'); postControl('mode', 'paused'); sendPlayback({ mode: 'paused' }); notify('Mode changed', 'Trading paused'); }} className={mode==='paused'?btn:btnSecondary}>Pause</button>
        <button onClick={() => queueBuy()} disabled={preparing || pausedByRisk || !switches.app} className={btn}>Buy</button>
        <button onClick={() => { setPreparing(true); postControl('prepare', 'sell').finally(()=>setPreparing(false)); notify('Sell prepared', 'Sign in Xaman'); }} disabled={preparing} className={btn}>Sell</button>
      </div>
      <div className="flex gap-2 mb-3">
        <button type="button" onClick={requestSuggestion} disabled={suggesting} className={btnSecondary}>{suggesting ? 'AI…' : 'AI'}</button>
        <button onClick={() => postControl('cleanup_trustlines', true)} className={btnSecondary}>Cleanup</button>
      </div>
      {(() => {
        const scored = [...scanReasons].map(r => scoreToken(r, rules)).filter(r => !heldNames.has(String(r.token || '').toUpperCase()) && !dismissedNames.has(String(r.token || '').toUpperCase())).sort((a, b) => Number(b.pass) - Number(a.pass) || b.score - a.score);
        const best = scored[0];
        const walletBlocked = drawdownLift > 0 && xrpBal > 0 && xrpBal < drawdownLift;
        const fix = best?.fixes?.[0];
        const setRule = (key: keyof ScoreRules, value: number) => {
          const next = { ...rules, [key]: key === 'min24hMove' || key === 'minVolumePace' ? Math.max(0, value) : value };
          setRules(next);
          saveToServer({ [key]: value });
          sendPlayback({ rules: next });
        };
        return (
          <div className="rounded-xl border border-cyan-900/40 bg-black/30 px-3 py-3 mb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs tracking-widest text-cyan-300">DESK SCORE</div>
              {dismissedNames.size > 0 && <button type="button" onClick={() => saveDismissed({ clear: true })} className="text-xs text-cyan-300">Clear dismissed</button>}
            </div>
            {dismissedNames.size > 0 && (
              <div className="flex flex-wrap gap-2 mt-2">
                {[...dismissedNames].map((name) => (
                  <button key={name} type="button" onClick={() => saveDismissed({ token: name, undo: true })} className="text-xs text-cyan-200 underline">{name} back</button>
                ))}
              </div>
            )}
            {buyNote && <div className="mt-3 rounded-lg border border-cyan-300 bg-cyan-900/60 px-3 py-3 text-base text-white">{buyNote}</div>}
            {signLink?.url && <a href={signLink.url} target="_blank" rel="noopener" className={btn + ' mt-3 inline-block'}>Open in Xaman</a>}
            {!best && <div className="text-cyan-200/60 mt-1">{dismissedNames.size ? 'The names on this scan are dismissed.' : heldNames.size ? 'No new name. What you already hold is not suggested.' : 'Waiting for a scan'}</div>}
            {best && walletBlocked && <div className="text-amber-300 mt-1">Wallet {xrpBal.toFixed(0)} XRP is under the {drawdownLift} lift. {best.token}{best.pass ? ' is ready' : `: ${best.fails[0]}`} once the wallet clears it.</div>}
            {best && !walletBlocked && best.pass && <div className="text-emerald-400 text-lg font-semibold mt-1">{best.token} ready</div>}
            {best && !walletBlocked && !best.pass && (
              <div className="mt-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-white text-lg font-semibold">{best.token}</div>
                  <button type="button" onClick={() => saveDismissed({ token: best.token })} className={btnSecondary}>Dismiss</button>
                </div>
                <div className="text-amber-300 text-sm">{best.fails[0]}</div>
              </div>
            )}
            {best && !walletBlocked && best.pass && (
              <div className="mt-2"><button type="button" onClick={() => saveDismissed({ token: best.token })} className={btnSecondary}>Dismiss {best.token}</button></div>
            )}
            {best && !walletBlocked && (best.pass || fix) && (
              <div className="flex flex-wrap gap-2 mt-3">
                {!best.pass && fix && (
                  <button type="button" onClick={() => setRule(fix.key, fix.value)} className={btn}>{fix.label}</button>
                )}
                {best.pass && <button type="button" disabled={preparing || !switches.app} onClick={() => queueBuy(best.token)} className={btn}>Buy {best.token}</button>}
              </div>
            )}
            {(() => {
              const local = suggestRules(scored, rules);
              const idea = aiAdvice && local && aiAdvice.token === local.token && !heldNames.has(String(aiAdvice.token || '').toUpperCase()) ? aiAdvice : local;
              if (!idea) return null;
              const tone = idea.rating >= 4 ? 'bg-emerald-400' : idea.rating <= 2 ? 'bg-red-400' : 'bg-amber-300';
              const toneText = idea.rating >= 4 ? 'text-emerald-400' : idea.rating <= 2 ? 'text-red-300' : 'text-amber-200';
              const apply = async () => {
                const next = { ...rules, min24hMove: idea.min24hMove, minVolumePace: idea.minVolumePace, maxSpreadPct: idea.maxSpreadPct };
                setRules(next);
                saveToServer({ min24hMove: next.min24hMove, minVolumePace: next.minVolumePace, maxSpreadPct: next.maxSpreadPct });
                setVote('up');
                const token = adminSessionToken();
                const res = await fetch('/api/v1/trading/agreement', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
                  body: JSON.stringify({ action: 'tell', rules: next, riskLevel, mode, intervalMin }),
                });
                const data = await res.json().catch(() => null);
                if (data) setAgreement(data);
                fetch('/api/v1/trading/suggestions', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
                  body: JSON.stringify({ mode, riskLevel, intervalMin, reason: idea.reason, decision: 'accepted', market: { ...idea, vote: 'up' } }),
                }).catch(() => {});
                const line = `Told the bot: move ${next.min24hMove}%, volume ${next.minVolumePace}x, spread ${next.maxSpreadPct}%.`;
                setBuyNote(res.ok ? line : 'Those numbers did not reach the bot.');
                setLastAction(new Date().toLocaleTimeString() + ' rules sent to the bot');
                notify('Rules sent to the bot', `${next.min24hMove}% · ${next.minVolumePace}x · ${next.maxSpreadPct}%`);
              };
              const reject = () => {
                setVote('down');
                const token = adminSessionToken();
                fetch('/api/v1/trading/suggestions', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
                  body: JSON.stringify({ mode, riskLevel, intervalMin, reason: idea.reason, decision: 'denied', market: { ...idea, vote: 'down' } }),
                }).catch(() => {});
                notify('Suggestion skipped', idea.token);
              };
              return (
                <div className="mt-3">
                  <div className="text-xs tracking-widest text-cyan-300 mb-2">AI SUGGESTS</div>
                  <div className="grid grid-cols-3 gap-2">
                    <div><div className="text-xs text-cyan-200/70">Min move %</div><div className="text-lg font-semibold text-white">{idea.min24hMove}</div></div>
                    <div><div className="text-xs text-cyan-200/70">Min volume</div><div className="text-lg font-semibold text-white">{idea.minVolumePace}x</div></div>
                    <div><div className="text-xs text-cyan-200/70">Max spread %</div><div className="text-lg font-semibold text-white">{idea.maxSpreadPct}</div></div>
                  </div>
                  <div className="flex justify-between text-xs text-cyan-200/70 mt-3">
                    <span>Poor Buy</span><span className={toneText}>{idea.label}</span><span>Good Buy</span>
                  </div>
                  <div className="mt-1 flex gap-1">
                    {[1, 2, 3, 4, 5].map(n => <div key={n} className={`h-2 flex-1 rounded ${n <= idea.rating ? tone : 'bg-slate-700'}`} />)}
                  </div>
                  <div className="text-sm text-cyan-100/80 mt-2">{idea.reason}</div>
                  {(() => {
                    const looser = idea.min24hMove < rules.min24hMove || idea.minVolumePace < rules.minVolumePace || idea.maxSpreadPct > rules.maxSpreadPct;
                    return (
                      <div className="flex gap-2 mt-2">
                        <button type="button" onClick={reject} className={vote === 'down' ? btn : btnSecondary}>👎</button>
                        {looser
                          ? <div className="text-sm text-amber-200">Looser than the desk. Not applied.</div>
                          : <button type="button" onClick={apply} className={vote === 'up' ? btn : btnSecondary}>👍 Use these</button>}
                      </div>
                    );
                  })()}
                </div>
              );
            })()}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
              <label className="text-xs text-cyan-200">Min move %
                <input type="number" step="0.1" value={rules.min24hMove} onChange={(e) => setRule('min24hMove', Number(e.target.value))} className="mt-1 w-full bg-slate-800 border border-cyan-700 rounded-lg px-2 py-2 text-base text-white" />
              </label>
              <label className="text-xs text-cyan-200">Min volume
                <input type="number" step="0.1" value={rules.minVolumePace} onChange={(e) => setRule('minVolumePace', Number(e.target.value))} className="mt-1 w-full bg-slate-800 border border-cyan-700 rounded-lg px-2 py-2 text-base text-white" />
              </label>
              <label className="text-xs text-cyan-200">Max spread %
                <input type="number" step="0.1" value={rules.maxSpreadPct} onChange={(e) => setRule('maxSpreadPct', Number(e.target.value))} className="mt-1 w-full bg-slate-800 border border-cyan-700 rounded-lg px-2 py-2 text-base text-white" />
              </label>
            </div>
          </div>
        );
      })()}
      {lastAction && <div className="text-sm text-cyan-300/70 mb-2">{lastAction}</div>}

      {suggestion && (
        <div className="rounded-3xl px-4 py-4 mb-3 border border-cyan-400/60 bg-cyan-950/40">
          <div className="text-sm tracking-widest text-cyan-300">AI SUGGESTION</div>
          <div className="text-lg font-semibold mt-1">{suggestion.mode?.toUpperCase()} · Risk {suggestion.riskLevel} · {suggestion.intervalMin}m</div>
          <p className="text-sm text-cyan-100/80 mt-2">{suggestion.reason}</p>
          <div className="flex gap-2 mt-3">
            <button onClick={() => decide('accepted')} className="rounded-lg px-4 py-2 text-sm bg-cyan-500 text-white">Accept</button>
            <button onClick={() => decide('denied')} className="rounded-lg px-4 py-2 text-sm bg-slate-700 text-white">Deny</button>
          </div>
        </div>
      )}
      <Section id="controls" title="Settings">
        <div className="flex justify-end mb-2">
          <button onClick={toggleControls} className="text-sm text-cyan-300">{controlsLocked ? '🔒 Controls locked' : '🔓 Lock controls'}</button>
        </div>
        <div className="space-y-4">
          <div>
            <div className="text-base text-cyan-100 mb-1">
              Goal +{goal} XRP / 30d · P&L {pnl.toFixed(2)} after fees ({progress.toFixed(0)}%)
              {pausedByRisk && <span className="ml-2 text-red-400">Paused by daily loss</span>}
            </div>
            <div className="flex items-center gap-2">
              <input type="range" min={5} max={100} value={goal} disabled={controlsLocked}
                onChange={(e) => { const v = Number(e.target.value); setGoal(v); postControl('goal', v); saveToServer({ goalXrp: v }); sendPlayback({ goalXrp: v }); }}
                className="w-full accent-cyan-400 disabled:opacity-40" />
            </div>
          </div>

          <div>
            <div className="text-base text-cyan-100 mb-1">Risk Level {riskLevel} – {riskLabels[riskLevel]}</div>
            <div className="flex items-center gap-2">
              <input type="range" min={1} max={5} value={riskLevel} disabled={controlsLocked}
                onChange={(e) => { const v = Number(e.target.value); setRiskLevel(v); postControl('unlock_risk', { locked: false }); postControl('risk_level', v); saveToServer({ riskLevel: v }); sendPlayback({ riskLevel: v, riskLocked: false, riskAuthority: 'desk' }); }}
                className="w-full accent-cyan-400 disabled:opacity-40" />
            </div>
          </div>

          <div className="text-base text-cyan-100 space-y-2">
            <div>Sweep {sweepPct}% of excess over {floorXrp} XRP</div>
            <div className="flex items-center gap-2">
              <input type="range" min={0} max={100} value={sweepPct} disabled={controlsLocked} onChange={(e) => { const v = Number(e.target.value); setSweepPct(v); postControl('sweep_pct', v, { sweepPct: v }); saveToServer({ sweepPct: v }); sendPlayback({ sweepPct: v }); fetch('/api/v1/trading/sweep', { method: 'POST', headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + (adminSessionToken()) }, body: JSON.stringify({ pct: v }) }).catch(() => {}); }} className="flex-1 disabled:opacity-40" />
              <span className="w-10">{sweepPct}%</span>
            </div>
            <div className="grid grid-cols-2 gap-3 mt-3">
              <label className="flex flex-col gap-1">
                <span className="text-sm text-cyan-200">Floor</span>
                <div className="flex items-center gap-2">
                  <input type="number" min={0} value={floorXrp} disabled={controlsLocked} onChange={(e) => { const v = Number(e.target.value); setFloorXrp(v); postControl('floor_xrp', v, { floorXrp: v }); saveToServer({ floorXrp: v }); sendPlayback({ floorXrp: v }); fetch('/api/v1/trading/sweep', { method: 'POST', headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + (adminSessionToken()) }, body: JSON.stringify({ floor: v }) }).catch(() => {}); }} className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base text-white disabled:opacity-40" />
                  <span className="text-cyan-200 text-sm">XRP</span>
                </div>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-sm text-cyan-200">Daily loss</span>
                <div className="flex items-center gap-2">
                  <input type="number" value={dailyLossLimit} onChange={(e) => { const v = Number(e.target.value); setDailyLossLimit(v); postControl('daily_loss_limit', v); saveToServer({ dailyLossLimitXrp: v }); sendPlayback({ dailyLossLimitXrp: v }); }} className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base text-white" />
                  <span className="text-cyan-200 text-sm">XRP</span>
                </div>
              </label>
            </div>
            <label className="flex flex-col gap-1 mt-3">
              <span className="text-sm text-cyan-200">Scan interval</span>
              <select value={intervalMin} onChange={(e) => { const v = Number(e.target.value); setIntervalMin(v); postControl('interval_min', v); saveToServer({ intervalMin: v }); sendPlayback({ intervalMin: v }); }} className="bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base text-white">
                <option value={15}>15 minutes</option><option value={30}>30 minutes</option><option value={60}>1 hour</option><option value={240}>4 hours</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 mt-3">
              <span className="text-sm text-cyan-200">Drawdown pause lifts above</span>
              <div className="flex items-center gap-2">
                <input type="number" min={0} value={drawdownLift} onChange={(e) => { const v = Number(e.target.value); setDrawdownLift(v); saveToServer({ drawdownLiftXrp: v }); sendPlayback({ drawdownLiftXrp: v }); }} className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base text-white" />
                <span className="text-cyan-200 text-sm">XRP</span>
              </div>
              <span className="text-xs text-cyan-200/60">Bot pauses entries when wallet is below this. Set to 0 to disable.</span>
            </label>
          </div>



          {signLink?.url && (
            <div className="p-3 bg-black/30 rounded-xl text-xs border border-cyan-800/40">
              <div className="text-cyan-300 mb-1">{signLink.label || 'Sign in Xaman'}</div>
              {expirySec != null && <div className="text-cyan-200/60 mb-1">Expires {Math.floor(expirySec/60)}:{String(expirySec%60).padStart(2,'0')}</div>}
              <a href={signLink.url} target="_blank" rel="noopener" className={btn + ' inline-block'}>Open in Xaman</a>
            </div>
          )}
        </div>
      </Section>

      <Section id="scan" title="Last Scan Reasons">
        <ul className="text-sm text-cyan-100 space-y-2">
          {visibleScans.map((r, i) => {
            const s = scoreToken(r, rules);
            const when = r.at || status?.as_of;
            let clock = '';
            if (when) {
              const d = new Date(when);
              if (!Number.isNaN(d.getTime())) {
                clock = d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
              }
            }
            return (
              <li key={r.token || i}>
                <div className="flex items-baseline justify-between gap-3">
                  <div className={s.pass ? 'text-emerald-400' : 'text-amber-200'}>{r.token}: {s.pass ? 'Pass' : s.fails[0]}</div>
                  {clock && <div className="text-cyan-200/70 text-xs whitespace-nowrap">{clock}</div>}
                </div>
                <div className="text-cyan-200/70 text-xs">
                  {[s.move != null ? `24h ${s.move > 0 ? '+' : ''}${s.move}%` : '', s.pace != null ? `volume ${s.pace}x` : '', s.spread != null ? `spread ${s.spread}%` : ''].filter(Boolean).join(' · ') || 'No numbers in this scan'}
                </div>
                {s.pass && /4h trend failed/i.test(r.reason || '') && <div className="text-amber-200/80 text-xs">Your rules pass. The bot also wants the 4h price to be up, and that is not one of these settings.</div>}
              </li>
            );
          })}
        </ul>
        {scanReasons.length > 4 && (
          <button onClick={() => setShowAllScans(!showAllScans)} className="text-sm text-cyan-400 mt-2">
            {showAllScans ? 'Show less' : `Show ${scanReasons.length - 4} more`}
          </button>
        )}
      </Section>

      <Section id="tx" title="Recent Transactions">
        <table className="w-full text-sm text-cyan-100/80">
          <thead><tr className="border-b border-cyan-900"><th className="text-left py-1.5">Time</th><th className="text-left py-1.5">Type</th><th className="text-left py-1.5">Status</th></tr></thead>
          <tbody>
            {recentTx.map((tx, i) => {
              let time = tx.time || '';
              try {
                const d = new Date(time);
                if (!isNaN(d.getTime())) {
                  time = d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
                }
              } catch {}
              return (
                <tr key={i} className="border-b border-cyan-950">
                  <td className="py-1.5 text-xs whitespace-nowrap">{time}</td>
                  <td className="py-1.5">{tx.type}</td>
                  <td className="py-1.5 text-cyan-300">{tx.status}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>

      <Section id="events" title="Event Log">
        <ul className="text-xs text-cyan-200/50 space-y-0.5 max-h-24 overflow-y-auto">
          {events.map((ev, i) => <li key={i}>{ev}</li>)}
        </ul>
      </Section>
    </div>
  );
}
