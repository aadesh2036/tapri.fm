import { DynamoTapriRepo } from './dynamoRepo.js';
import { MemoryTapriRepo } from './memoryRepo.js';
import type { CreateRepoOptions, ITapriRepo } from './types.js';

export type StorageMode = 'memory' | 'dynamodb';

export function getStorageMode(): StorageMode {
  return process.env.STORAGE_MODE === 'dynamodb' ? 'dynamodb' : 'memory';
}

export function createTapriRepo(options?: CreateRepoOptions): ITapriRepo {
  if (getStorageMode() === 'dynamodb') {
    return new DynamoTapriRepo(options);
  }
  return new MemoryTapriRepo(options);
}
