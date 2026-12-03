// 閉じていた間（アプリを閉じていた、画面を離れていた）の時間経過の簡略計算。
// 同じシミュレーションを普段より大きな刻み幅で早送りする。端末の負荷を抑えるため上限を設ける。

/** 早送りの刻み幅（シミュレーション秒）。普段は0.075秒。 */
export const CATCHUP_DT = .35;
/** 早送りする最大の時間（秒）。これより長く閉じていた場合も、この時間ぶんだけ進める。 */
export const CATCHUP_MAX = 2 * 3600;
/** これより短い不在は早送りしない（秒）。 */
export const CATCHUP_MIN = 10;

export type CatchUpPlan = { seconds: number; steps: number; skipped: number };

export function catchUpPlan(gapMs: number): CatchUpPlan {
  const gap = Number.isFinite(gapMs) ? Math.max(0, gapMs / 1000) : 0;
  if (gap < CATCHUP_MIN) return { seconds: 0, steps: 0, skipped: 0 };
  const seconds = Math.min(CATCHUP_MAX, gap);
  return { seconds, steps: Math.ceil(seconds / CATCHUP_DT), skipped: gap - seconds };
}

/** 「1時間20分」のような日本語の長さ。 */
export function duration(seconds: number) {
  const m = Math.round(seconds / 60), h = Math.floor(m / 60), r = m % 60;
  return h ? `${h}時間${r ? `${r}分` : ''}` : `${Math.max(1, m)}分`;
}
