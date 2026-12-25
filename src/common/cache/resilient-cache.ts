import { Logger } from '@nestjs/common';
import KeyvRedis from '@keyv/redis';

const logger = new Logger('ResilientRedisCache');
const ERROR_LOG_INTERVAL_MS = 30_000;

export function createResilientRedisStore(redisUrl?: string): KeyvRedis<any>[] {
  if (!redisUrl) {
    logger.warn('REDIS_URL is not set; running without Redis cache.');
    return [];
  }

  const store = new KeyvRedis(
    {
      url: redisUrl,
      disableOfflineQueue: true,
      socket: {
        connectTimeout: 2000,
        reconnectStrategy: (retries) => Math.min(retries * 200, 5000),
      },
    },
    {
      throwOnConnectError: false,
      throwOnErrors: false,
      connectionTimeout: 2000,
    },
  );

  let lastErrorLogAt = 0;

  store.on('error', (error: unknown) => {
    const now = Date.now();
    if (now - lastErrorLogAt >= ERROR_LOG_INTERVAL_MS) {
      lastErrorLogAt = now;
      const message = error instanceof Error ? error.message : String(error);
      logger.warn(`Redis cache unavailable, bypassing cache: ${message}`);
    }
  });

  store.on('connect', () => {
    lastErrorLogAt = 0;
    logger.log('Redis cache connected.');
  });

  return [store];
}
