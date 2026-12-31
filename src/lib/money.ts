export type Currency = "INR" | "USD";

export interface RateInfo {
  usdPerInr: number;
  asOf: string;
  source: string;
  live: boolean;
}

/** Mid-market INR→USD from ExchangeRate-API, 26 Nov 2026. Display fallback only. */
export const FALLBACK_RATE: RateInfo = {
  usdPerInr: 0.010829,
  asOf: "Thu, 26 Nov 2026 00:02:31 +0000",
  source: "ExchangeRate-API fallback",
  live: false,
};

export function inrToUsd(inr: number, usdPerInr: number): number {
  return inr * usdPerInr;
}

export function formatInr(value: number): string {
  if (!Number.isFinite(value)) return "₹—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
  }).format(value);
}

export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return "$—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatRate(usdPerInr: number): string {
  return usdPerInr.toFixed(6);
}

export async function loadRate(): Promise<RateInfo> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/INR", {
      signal: ctrl.signal,
    });
    if (!res.ok) return FALLBACK_RATE;
    const data = (await res.json()) as {
      rates?: { USD?: number };
      time_last_update_utc?: string;
    };
    const usd = data.rates?.USD;
    if (typeof usd !== "number" || !(usd > 0) || usd > 1) return FALLBACK_RATE;
    return {
      usdPerInr: usd,
      asOf: data.time_last_update_utc ?? new Date().toUTCString(),
      source: "ExchangeRate-API",
      live: true,
    };
  } catch {
    return FALLBACK_RATE;
  } finally {
    clearTimeout(timer);
  }
}
