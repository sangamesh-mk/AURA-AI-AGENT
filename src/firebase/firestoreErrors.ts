export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export class FirestoreOfflineError extends Error {
  readonly isOffline = true;
  readonly operationType: OperationType;
  readonly path: string | null;

  constructor(message: string, operationType: OperationType, path: string | null) {
    super(message);
    this.name = 'FirestoreOfflineError';
    this.operationType = operationType;
    this.path = path;
  }
}

export function getFirestoreErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return String((error as { code?: unknown }).code || '').toLowerCase();
  }
  return '';
}

export function getFirestoreErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error ?? '');
}

export function isFirestorePermissionError(error: unknown): boolean {
  const code = getFirestoreErrorCode(error);
  const msg = getFirestoreErrorMessage(error);
  return (
    code === 'permission-denied' ||
    /missing or insufficient permissions|permission[-_\s]denied/i.test(msg)
  );
}

export function isFirestoreOfflineError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof FirestoreOfflineError) return true;
  if (typeof error === 'object' && (error as { isOffline?: unknown }).isOffline === true) {
    return true;
  }
  if (isFirestorePermissionError(error)) return false;

  const code = getFirestoreErrorCode(error);
  const msg = getFirestoreErrorMessage(error);

  if (code === 'unavailable' || code === 'failed-precondition') {
    return /offline|unavailable|network|transport/i.test(msg) || code === 'unavailable';
  }

  return /failed to get document because the client is offline|the client is offline|client is offline|unavailable/i.test(
    msg,
  );
}
