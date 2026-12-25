import { Logger, OnModuleDestroy } from '@nestjs/common';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import Redis from 'ioredis';

const ERROR_LOG_INTERVAL_MS = 30_000;

export class ResilientThrottlerStorage
  implements ThrottlerStorage, OnModuleDestroy
{
  private readonly logger = new Logger(ResilientThrottlerStorage.name);
  private readonly memoryFallback = new ThrottlerStorageService();
  private readonly redis?: Redis;
  private readonly redisStorage?: ThrottlerStorageRedisService;
  private lastErrorLogAt = 0;

  constructor(redisUrl?: string) {
    if (!redisUrl) {
      this.logger.warn(
        'REDIS_URL is not set; throttler will use in-memory storage.',
      );
      return;
    }

    this.redis = new Redis(redisUrl, {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      retryStrategy: (times) => Math.min(times * 200, 5000),
    });

    this.redis.on('error', (error: unknown) => {
      this.logRedisError(error);
    });

    this.redis.on('ready', () => {
      this.lastErrorLogAt = 0;
      this.logger.log('Redis throttler storage connected.');
    });

    this.redisStorage = new ThrottlerStorageRedisService(this.redis);
  }

  private logRedisError(error: unknown) {
    const now = Date.now();
    if (now - this.lastErrorLogAt >= ERROR_LOG_INTERVAL_MS) {
      this.lastErrorLogAt = now;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Redis throttler unavailable, falling back to memory storage: ${message}`,
      );
    }
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    if (this.redisStorage && this.redis?.status === 'ready') {
      try {
        return await this.redisStorage.increment(
          key,
          ttl,
          limit,
          blockDuration,
          throttlerName,
        );
      } catch (error) {
        this.logRedisError(error);
      }
    }

    return this.memoryFallback.increment(
      key,
      ttl,
      limit,
      blockDuration,
      throttlerName,
    );
  }

  onModuleDestroy() {
    this.redisStorage?.onModuleDestroy();
    this.redis?.disconnect();
  }
}
