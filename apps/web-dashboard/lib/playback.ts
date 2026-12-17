export async function sendPlayback(partial: Record<string, any> = {}) {
  try {
    const token = typeof window !== 'undefined' ? localStorage.getItem('adminToken') || 'temp-admin-token' : 'temp-admin-token';
    // Load current prefs so the snapshot is complete
    let prefs: any = {};
    try {
      const r = await fetch('/api/v1/user/preferences', { headers: { authorization: 'Bearer ' + token } });
      if (r.ok) prefs = await r.json();
    } catch {}
    const snapshot = {
      type: 'playback',
      mode: prefs.mode ?? 'auto',
      riskLevel: prefs.riskLevel ?? 3,
      goalXrp: prefs.goalXrp ?? 20,
      sweepPct: prefs.sweepPct ?? 50,
      floorXrp: prefs.floorXrp ?? 1000,
      dailyLossLimitXrp: prefs.dailyLossLimitXrp ?? 8,
      intervalMin: prefs.intervalMin ?? 30,
      controlsLocked: prefs.controlsLocked ?? false,
      drawdownLiftXrp: prefs.drawdownLiftXrp ?? 1000,
      notificationsEnabled: prefs.notificationsEnabled ?? false,
      at: new Date().toISOString(),
      ...partial,
    };
    await fetch('/api/v1/trading/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(snapshot),
    });
  } catch {}
}
