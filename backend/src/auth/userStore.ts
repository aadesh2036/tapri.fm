import {
  createHash,
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import {
  ConditionalCheckFailedException,
  DynamoDBClient,
} from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { getStorageMode } from '../repo/tapriRepo.js';
import { validateNickname } from '../security/guard.js';

const scrypt = promisify(scryptCb);

export const MIN_PASSCODE_LENGTH = 4;
export const MAX_PASSCODE_LENGTH = 48;

export interface UserAccount {
  userId: string;
  handle: string;
  normalizedHandle: string;
  passcodeHash: string;
  createdAtMs: number;
  lastLoginAtMs: number;
  loginCount: number;
  createdIp: string;
}

export interface LoginOrRegisterInput {
  handle: unknown;
  passcode: unknown;
  ip: string;
  checkRegisterQuota?: () => { ok: true } | { ok: false; message: string };
}

export type LoginOrRegisterResult =
  | {
      ok: true;
      user: {
        userId: string;
        handle: string;
        isNewUser: boolean;
        loginCount: number;
      };
    }
  | {
      ok: false;
      statusCode: number;
      code: string;
      message: string;
    };

export interface IUserStore {
  loginOrRegister(input: LoginOrRegisterInput): Promise<LoginOrRegisterResult>;
  getRegisteredCount(): number;
}

function normalizeHandle(handle: string): string {
  return handle.trim().toLowerCase().replace(/\s+/g, ' ');
}

function deriveUserId(normalizedHandle: string): string {
  const digest = createHash('sha256')
    .update(`tapri-user:${normalizedHandle}`)
    .digest('hex')
    .slice(0, 16);
  return `usr-${digest}`;
}

function validatePasscode(raw: unknown): { ok: true; passcode: string } | { ok: false; message: string } {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      message: `Passcode must be ${MIN_PASSCODE_LENGTH}–${MAX_PASSCODE_LENGTH} characters.`,
    };
  }
  const trimmed = raw.trim();
  if (trimmed.length < MIN_PASSCODE_LENGTH || trimmed.length > MAX_PASSCODE_LENGTH) {
    return {
      ok: false,
      message: `Passcode must be ${MIN_PASSCODE_LENGTH}–${MAX_PASSCODE_LENGTH} characters.`,
    };
  }
  return { ok: true, passcode: trimmed };
}

async function hashPasscode(passcode: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await scrypt(passcode, salt, 64)) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
}

async function verifyPasscode(passcode: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = (await scrypt(passcode, salt, expectedBuf.length)) as Buffer;
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

export class MemoryUserStore implements IUserStore {
  private readonly usersByHandle = new Map<string, UserAccount>();

  getRegisteredCount(): number {
    return this.usersByHandle.size;
  }

  async loginOrRegister(input: LoginOrRegisterInput): Promise<LoginOrRegisterResult> {
    const nickCheck = validateNickname(input.handle);
    if (!nickCheck.ok) {
      return {
        ok: false,
        statusCode: 400,
        code: nickCheck.code,
        message: nickCheck.message,
      };
    }

    const passCheck = validatePasscode(input.passcode);
    if (!passCheck.ok) {
      return {
        ok: false,
        statusCode: 400,
        code: 'INVALID_PASSCODE',
        message: passCheck.message,
      };
    }

    const handle = nickCheck.nickname;
    const norm = normalizeHandle(handle);
    const existing = this.usersByHandle.get(norm);
    const nowMs = Date.now();

    if (existing) {
      const valid = await verifyPasscode(passCheck.passcode, existing.passcodeHash);
      if (!valid) {
        return {
          ok: false,
          statusCode: 401,
          code: 'INVALID_CREDENTIALS',
          message: 'Incorrect passcode for this handle.',
        };
      }

      existing.handle = handle;
      existing.lastLoginAtMs = nowMs;
      existing.loginCount += 1;

      return {
        ok: true,
        user: {
          userId: existing.userId,
          handle: existing.handle,
          isNewUser: false,
          loginCount: existing.loginCount,
        },
      };
    }

    if (input.checkRegisterQuota) {
      const quota = input.checkRegisterQuota();
      if (!quota.ok) {
        return {
          ok: false,
          statusCode: 429,
          code: 'REGISTRATION_RATE_LIMITED',
          message: quota.message,
        };
      }
    }

    const passcodeHash = await hashPasscode(passCheck.passcode);
    const created: UserAccount = {
      userId: deriveUserId(norm),
      handle,
      normalizedHandle: norm,
      passcodeHash,
      createdAtMs: nowMs,
      lastLoginAtMs: nowMs,
      loginCount: 1,
      createdIp: input.ip,
    };
    this.usersByHandle.set(norm, created);

    return {
      ok: true,
      user: {
        userId: created.userId,
        handle: created.handle,
        isNewUser: true,
        loginCount: 1,
      },
    };
  }
}

interface DynamoUserItem extends UserAccount {
  PK: `USER#${string}`;
  SK: 'META';
  entityType: 'USER';
}

export class DynamoUserStore implements IUserStore {
  private readonly doc: DynamoDBDocumentClient;
  private readonly tableName: string;
  private knownCount = 0;

  constructor(options?: { tableName?: string; region?: string; endpoint?: string }) {
    const region = options?.region || process.env.AWS_REGION || 'ap-south-1';
    const endpoint = options?.endpoint || process.env.DYNAMODB_ENDPOINT;
    this.tableName = options?.tableName || process.env.DYNAMODB_TABLE_NAME || 'tapri-fm-room';

    const client = new DynamoDBClient({
      region,
      ...(endpoint ? { endpoint } : {}),
    });
    this.doc = DynamoDBDocumentClient.from(client, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }

  getRegisteredCount(): number {
    return this.knownCount;
  }

  async loginOrRegister(input: LoginOrRegisterInput): Promise<LoginOrRegisterResult> {
    const nickCheck = validateNickname(input.handle);
    if (!nickCheck.ok) {
      return {
        ok: false,
        statusCode: 400,
        code: nickCheck.code,
        message: nickCheck.message,
      };
    }

    const passCheck = validatePasscode(input.passcode);
    if (!passCheck.ok) {
      return {
        ok: false,
        statusCode: 400,
        code: 'INVALID_PASSCODE',
        message: passCheck.message,
      };
    }

    const handle = nickCheck.nickname;
    const norm = normalizeHandle(handle);
    const pk: `USER#${string}` = `USER#${norm}`;
    const nowMs = Date.now();

    const getRes = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: pk, SK: 'META' },
        ConsistentRead: true,
      })
    );

    const existing = getRes.Item as DynamoUserItem | undefined;
    if (existing) {
      const valid = await verifyPasscode(passCheck.passcode, existing.passcodeHash);
      if (!valid) {
        return {
          ok: false,
          statusCode: 401,
          code: 'INVALID_CREDENTIALS',
          message: 'Incorrect passcode for this handle.',
        };
      }

      const nextCount = (existing.loginCount || 0) + 1;
      await this.doc.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { PK: pk, SK: 'META' },
          UpdateExpression: 'SET handle = :h, lastLoginAtMs = :now, loginCount = :cnt',
          ExpressionAttributeValues: {
            ':h': handle,
            ':now': nowMs,
            ':cnt': nextCount,
          },
        })
      );

      return {
        ok: true,
        user: {
          userId: existing.userId,
          handle,
          isNewUser: false,
          loginCount: nextCount,
        },
      };
    }

    if (input.checkRegisterQuota) {
      const quota = input.checkRegisterQuota();
      if (!quota.ok) {
        return {
          ok: false,
          statusCode: 429,
          code: 'REGISTRATION_RATE_LIMITED',
          message: quota.message,
        };
      }
    }

    const passcodeHash = await hashPasscode(passCheck.passcode);
    const item: DynamoUserItem = {
      PK: pk,
      SK: 'META',
      entityType: 'USER',
      userId: deriveUserId(norm),
      handle,
      normalizedHandle: norm,
      passcodeHash,
      createdAtMs: nowMs,
      lastLoginAtMs: nowMs,
      loginCount: 1,
      createdIp: input.ip,
    };

    try {
      await this.doc.send(
        new PutCommand({
          TableName: this.tableName,
          Item: item,
          ConditionExpression: 'attribute_not_exists(PK)',
        })
      );
      this.knownCount += 1;
    } catch (err) {
      const isCond =
        err instanceof ConditionalCheckFailedException ||
        (typeof err === 'object' &&
          err !== null &&
          'name' in err &&
          (err as { name?: string }).name === 'ConditionalCheckFailedException');
      if (isCond) {
        return {
          ok: false,
          statusCode: 409,
          code: 'HANDLE_CONFLICT',
          message: 'Handle was just claimed — please try logging in again.',
        };
      }
      throw err;
    }

    return {
      ok: true,
      user: {
        userId: item.userId,
        handle: item.handle,
        isNewUser: true,
        loginCount: 1,
      },
    };
  }
}

export function createUserStore(): IUserStore {
  return getStorageMode() === 'dynamodb' ? new DynamoUserStore() : new MemoryUserStore();
}
