// 季節と天候。世界のシード・初期設定・シミュレーション経過時間だけから決まる純粋な関数で、
// 保存データに状態を持たない（同じ時刻なら再読み込みしても同じ天気になる）。
import { random, type Settings } from './world';

export type Weather = 'clear' | 'cloudy' | 'rain' | 'storm' | 'snow' | 'fog';
export type Environment = {
  /** 1年の中の位置（0〜1）。0が春の始まり。 */
  year: number;
  season: '春' | '夏' | '秋' | '冬';
  weather: Weather;
  /** 天候の強さ（0〜1）。切り替わりの前後はなめらかに変化する。 */
  intensity: number;
  rain: number; snow: number; fog: number; storm: number;
  /** 季節と天候を含む現在の気温（℃）。 */
  temperature: number;
  /** 植物の育ちやすさ（0〜約2）。 */
  growth: number;
  /** 地面と木に積もる雪の量（0〜1、描画用）。 */
  snowCover: number;
  /** 紅葉の度合い（0〜1、描画用）。 */
  autumn: number;
};

export const weatherNames: Record<Weather, string> = { clear: '晴れ', cloudy: 'くもり', rain: '雨', storm: '雷雨', snow: '雪', fog: '霧' };

const daySeconds = (s: Settings) => s.day * 3600;

/** 経過したシミュレーション時間を、世界内の日・時・分に換算する。 */
export function worldAge(s: Settings, elapsed: number) {
  const minutes = Math.floor(Math.max(0, elapsed) / daySeconds(s) * 1440);
  return { days: Math.floor(minutes / 1440), hours: Math.floor(minutes / 60) % 24, minutes: minutes % 60 };
}

/** 1年の長さ（シミュレーション秒）。昼夜の長さの16倍。昼夜1時間なら16時間で四季が一巡する。 */
export const yearLength = (s: Settings) => daySeconds(s) * 16;
/** 1つの天候が続く長さ（シミュレーション秒）。 */
export const weatherSpan = (s: Settings) => Math.max(180, daySeconds(s) / 12);

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** 季節だけによる気温（天候を含まない）。春0→夏に最高→秋0→冬に最低。 */
export function seasonalTemperature(s: Settings, elapsed: number) {
  const year = ((elapsed / yearLength(s)) % 1 + 1) % 1;
  return s.temperature + s.seasons / 100 * 11 * Math.sin(Math.PI * 2 * (year - .125));
}

function pick(seed: number, s: Settings, slot: number, base: number) {
  const rng = random((seed ^ Math.imul(slot + 1, 0x9e3779b1)) >>> 0);
  const h = s.humidity / 100;
  const roll = rng(), strength = .45 + rng() * .55;
  const wet = .1 + h * .42, fog = .04 + h * .1, cloudy = .22;
  let weather: Weather;
  if (roll < wet) weather = rng() < .08 + s.disasters / 100 * .3 ? 'storm' : 'rain';
  else if (roll < wet + fog) weather = 'fog';
  else if (roll < wet + fog + cloudy) weather = 'cloudy';
  else weather = 'clear';
  if ((weather === 'rain' || weather === 'storm') && base < 1.5) weather = 'snow';
  return { weather, strength };
}

export function environment(seed: number, s: Settings, elapsed: number): Environment {
  const year = ((elapsed / yearLength(s)) % 1 + 1) % 1;
  const base = seasonalTemperature(s, elapsed);
  const span = weatherSpan(s);
  const slot = Math.floor(elapsed / span), t = elapsed / span - slot;
  const { weather, strength } = pick(seed, s, slot, base);
  // 切り替わりの前後15%で強さをなめらかに上げ下げする。
  const ramp = Math.min(1, t / .15, (1 - t) / .15);
  const intensity = strength * Math.max(0, ramp);
  const rain = weather === 'rain' || weather === 'storm' ? intensity : 0;
  const snow = weather === 'snow' ? intensity : 0;
  const fog = weather === 'fog' ? intensity : weather === 'rain' ? intensity * .35 : 0;
  const storm = weather === 'storm' ? intensity : 0;
  const temperature = base - rain * 2.5 - snow * 2 + (weather === 'clear' ? 1 : 0);
  // 植物はその世界の平均気温に適応しているとみなし、平均からのずれ（季節・天候）で育ち方が変わる。
  // 絶対気温で決めると、氷雪の世界では一年中育たず生態系が成り立たないため。
  const warmth = clamp(1 + (temperature - s.temperature) / 12, .05, 1.3) * clamp((s.temperature + 16 - temperature) / 8);
  const growth = warmth * (1 + rain * .8) * (.4 + s.humidity / 80);
  const snowCover = clamp((1.5 - base) / 7) * clamp(s.humidity / 35) * (s.seasons > 0 || s.temperature < 1 ? 1 : 0);
  const autumn = s.seasons / 100 * clamp(1 - Math.abs(year - .62) / .13);
  const season = year < .25 ? '春' : year < .5 ? '夏' : year < .75 ? '秋' : '冬';
  return { year, season, weather, intensity, rain, snow, fog, storm, temperature, growth, snowCover, autumn };
}

/**
 * 世界の時刻（0〜24時）。描画の昼夜と同じ計算：生まれた時刻からの現実の経過を、1日の長さ（時間）に合わせて速める。
 * 1日24時間の世界では現実の時刻と同じになる。
 */
export function worldHour(date: Date, born: number, dayHours: number) {
  const local = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  const hour = (local + (date.getTime() - born) / 3600000 * (24 / dayHours - 1)) % 24;
  return hour < 0 ? hour + 24 : hour;
}
/** 世界の時刻の明るさ（0〜1）。 */
export const daylightAt = (hour: number) => Math.max(0, Math.min(1, .25 + Math.cos((hour - 12) / 24 * Math.PI * 2) * .9));
export type DayPhase = 'morning' | 'day' | 'evening' | 'night';
export const dayPhaseNames: Record<DayPhase, string> = { morning: '朝', day: '昼', evening: '夕', night: '夜' };
/** 世界の時刻の区分：朝5〜10時、昼10〜16時、夕16〜19時、夜19〜5時。 */
export const dayPhase = (hour: number): DayPhase => hour >= 5 && hour < 10 ? 'morning' : hour >= 10 && hour < 16 ? 'day' : hour >= 16 && hour < 19 ? 'evening' : 'night';
