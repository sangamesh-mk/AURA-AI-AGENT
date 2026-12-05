import React, { useState } from 'react';
import { AlertTriangle, Check, ShieldAlert, X } from 'lucide-react';
import { TaskItem } from '../shared/types';

interface ApprovalModalProps {
  task: TaskItem | null;
  onApprove: (taskId: string) => Promise<void>;
  onReject: (taskId: string) => Promise<void>;
  onClose: () => void;
}

export const ApprovalModal: React.FC<ApprovalModalProps> = ({
  task,
  onApprove,
  onReject,
  onClose,
}) => {
  const [submitting, setSubmitting] = useState<'approve' | 'reject' | null>(null);
  if (!task || !task.pendingApproval) return null;

  const { pendingApproval } = task;

  const handleApprove = async () => {
    setSubmitting('approve');
    try {
      await onApprove(task.id);
      onClose();
    } finally {
      setSubmitting(null);
    }
  };

  const handleReject = async () => {
    setSubmitting('reject');
    try {
      await onReject(task.id);
      onClose();
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="approval-modal-title"
    >
      <div className="w-full max-w-xl max-h-[92dvh] rounded-xl border border-neutral-200 bg-white overflow-hidden flex flex-col">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-neutral-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert className="w-5 h-5 text-orange-600 shrink-0" />
            <h2 id="approval-modal-title" className="text-sm sm:text-base font-semibold text-black truncate">
              Approval Required Before External Action
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close approval modal"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-neutral-600 hover:text-black hover:bg-orange-50 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
          <div>
            <p className="text-xs font-medium text-neutral-600 mb-1">
              Proposed Action
            </p>
            <p className="text-sm font-semibold text-black break-words">
              {pendingApproval.title}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 text-xs">
            <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
              <p className="text-neutral-600 mb-1">External Service</p>
              <p className="font-medium text-black break-words">
                {pendingApproval.externalService}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
              <p className="text-neutral-600 mb-1">API Credit Impact</p>
              <p className="font-medium text-black break-words">
                {pendingApproval.consumesCredits
                  ? pendingApproval.creditNote || 'May consume paid credits'
                  : 'No paid API credits'}
              </p>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-neutral-600 mb-1">
              Why AURA Is Requesting This
            </p>
            <p className="text-sm text-neutral-800 leading-relaxed break-words">
              {pendingApproval.reason}
            </p>
          </div>

          <div>
            <p className="text-xs font-medium text-neutral-600 mb-1.5">
              Request Details
            </p>
            <pre className="p-3 rounded-lg bg-neutral-100 border border-neutral-200 text-black text-xs font-mono overflow-x-auto max-h-48">
              {JSON.stringify(pendingApproval.payloadSummary, null, 2)}
            </pre>
          </div>

          <div className="flex items-start gap-2 p-3 rounded-lg bg-orange-50 border border-orange-200 text-xs text-black">
            <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
            <span>
              High-credit discovery actions pause for confirmation before executing.
            </span>
          </div>
        </div>

        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-t border-neutral-200 flex flex-wrap items-center justify-end gap-2.5 sm:gap-3 bg-neutral-50 shrink-0">
          <button
            type="button"
            onClick={handleReject}
            disabled={submitting !== null}
            className="px-4 py-2 min-h-[40px] rounded-lg border border-neutral-300 bg-white text-xs font-medium text-black hover:bg-orange-50 transition-colors cursor-pointer"
          >
            {submitting === 'reject' ? 'Declining...' : 'Decline'}
          </button>
          <button
            type="button"
            onClick={handleApprove}
            disabled={submitting !== null}
            className="px-4 py-2 min-h-[40px] rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{submitting === 'approve' ? 'Executing...' : 'Approve & Execute'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
