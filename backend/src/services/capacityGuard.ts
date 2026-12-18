import { monitorEventLoopDelay, type IntervalHistogram } from 'node:perf_hooks';

export const PACKED_MESSAGE = 'Tapri is packed tonight — try again in a minute';
export const RSS_THRESHOLD_RATIO = 0.75;

export interface CapacityConfig {
  maxStalls: number;
  maxSoloCounters: number;
  maxTotalConnections: number;
  maxHeapMb: number;
}

export interface CapacityStats {
  totalConnections: number;
  activeStalls?: number;
  soloCounters?: number;
}

export type CapacityCheckResult =
  | { allowed: true }
  | { allowed: false; code: 'PACKED'; message: string; reason: string };

export interface HealthMetrics {
  memoryRssMb: number;
  heapUsedMb: number;
  eventLoopLagMs: number;
  maxHeapMb: number;
  rssRatio: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function readCapacityConfig(overrides?: Partial<CapacityConfig>): CapacityConfig {
  return {
    maxStalls: overrides?.maxStalls ?? parsePositiveInt(process.env.MAX_STALLS, 25),
    maxSoloCounters:
      overrides?.maxSoloCounters ?? parsePositiveInt(process.env.MAX_SOLO_COUNTERS, 150),
    maxTotalConnections:
      overrides?.maxTotalConnections ??
      parsePositiveInt(process.env.MAX_TOTAL_CONNECTIONS, 300),
    maxHeapMb: overrides?.maxHeapMb ?? parsePositiveInt(process.env.MAX_HEAP_MB, 768),
  };
}

export class CapacityGuard {
  private readonly config: CapacityConfig;
  private readonly loopMonitor: IntervalHistogram;
  private readonly startedAtMs: number;
  private disposed = false;

  constructor(overrides?: Partial<CapacityConfig>) {
    this.config = readCapacityConfig(overrides);
    this.startedAtMs = Date.now();
    this.loopMonitor = monitorEventLoopDelay({ resolution: 20 });
    this.loopMonitor.enable();
  }

  getConfig(): CapacityConfig {
    return { ...this.config };
  }

  getUptimeSec(): number {
    return Math.max(0, Math.floor((Date.now() - this.startedAtMs) / 1000));
  }

  getHealthMetrics(): HealthMetrics {
    const mem = process.memoryUsage();
    const memoryRssMb = Math.round((mem.rss / (1024 * 1024)) * 10) / 10;
    const heapUsedMb = Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10;

    const meanNs = this.loopMonitor.mean;
    const rawLagMs = Number.isFinite(meanNs) && meanNs > 0 ? meanNs / 1e6 : 0;
    const eventLoopLagMs = Math.round(rawLagMs * 100) / 100;

    return {
      memoryRssMb,
      heapUsedMb,
      eventLoopLagMs,
      maxHeapMb: this.config.maxHeapMb,
      rssRatio: Math.round((memoryRssMb / this.config.maxHeapMb) * 1000) / 1000,
    };
  }

  canAcceptConnection(stats: CapacityStats): CapacityCheckResult {
    if (stats.totalConnections >= this.config.maxTotalConnections) {
      return {
        allowed: false,
        code: 'PACKED',
        message: PACKED_MESSAGE,
        reason: `totalConnections (${stats.totalConnections}) >= MAX_TOTAL_CONNECTIONS (${this.config.maxTotalConnections})`,
      };
    }

    const metrics = this.getHealthMetrics();
    const maxAllowedRssMb = this.config.maxHeapMb * RSS_THRESHOLD_RATIO;
    if (metrics.memoryRssMb > maxAllowedRssMb) {
      return {
        allowed: false,
        code: 'PACKED',
        message: PACKED_MESSAGE,
        reason: `memoryRssMb (${metrics.memoryRssMb} MB) > 75% of MAX_HEAP_MB (${maxAllowedRssMb} MB)`,
      };
    }

    return { allowed: true };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loopMonitor.disable();
  }
}
