import { PendingApproval, TaskStatus } from '../../shared/types';

const ALLOWED_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  [TaskStatus.QUEUED]: [
    TaskStatus.RUNNING,
    TaskStatus.NEEDS_APPROVAL,
    TaskStatus.CANCELLED,
    TaskStatus.FAILED,
  ],
  [TaskStatus.RUNNING]: [
    TaskStatus.NEEDS_APPROVAL,
    TaskStatus.COMPLETED,
    TaskStatus.FAILED,
    TaskStatus.CANCELLED,
  ],
  [TaskStatus.NEEDS_APPROVAL]: [
    TaskStatus.RUNNING,
    TaskStatus.COMPLETED,
    TaskStatus.CANCELLED,
    TaskStatus.FAILED,
  ],
  [TaskStatus.COMPLETED]: [],
  [TaskStatus.FAILED]: [TaskStatus.QUEUED, TaskStatus.CANCELLED],
  [TaskStatus.CANCELLED]: [],
};

export function canTransitionTask(from: TaskStatus, to: TaskStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTaskTransition(from: TaskStatus, to: TaskStatus): void {
  if (!canTransitionTask(from, to)) {
    throw new Error(`Invalid task state transition from ${from} to ${to}.`);
  }
}

export const SENSITIVE_ACTION_TYPES: ReadonlySet<PendingApproval['actionType']> = new Set([
  'send_email',
  'trigger_workflow',
  'delete_prospect',
  'modify_external_record',
  'high_credit_operation',
]);

export function requiresExplicitApproval(
  toolName: string,
  options?: { consumesCredits?: boolean; estimatedCredits?: number; workflowRequiresApproval?: boolean },
): boolean {
  if (
    toolName === 'request_send_email' ||
    toolName === 'send_gmail_email' ||
    toolName === 'delete_prospect_record'
  ) {
    return true;
  }
  if (toolName === 'trigger_n8n_workflow') {
    return options?.workflowRequiresApproval ?? true;
  }
  if (options?.consumesCredits && (options.estimatedCredits ?? 0) > 10) {
    return true;
  }
  return false;
}
