/**
 * 3-level progressive disclosure component for destructive actions:
 * Level 1: button -> Level 2: confirm panel -> Level 3: typed confirmation + audit note.
 */

'use client';

import { useState } from 'react';

interface DestructiveDialogProps {
  buttonLabel: string;
  targetName: string;
  description: string;
  onConfirm: (payload: { confirmation: string; auditNote: string }) => Promise<void>;
}

export function DestructiveDialog({
  buttonLabel,
  targetName,
  description,
  onConfirm,
}: DestructiveDialogProps) {
  const [step, setStep] = useState<'idle' | 'confirm' | 'typed'>('idle');
  const [confirmation, setConfirmation] = useState('');
  const [auditNote, setAuditNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setStep('idle');
    setConfirmation('');
    setAuditNote('');
    setError(null);
  };

  const handleSubmit = async () => {
    if (confirmation.trim() !== targetName && confirmation.trim() !== 'DELETE') {
      setError(`Type "${targetName}" or DELETE to confirm.`);
      return;
    }
    if (auditNote.trim().length < 3) {
      setError('Provide a brief audit note (at least 3 characters).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm({ confirmation: confirmation.trim(), auditNote: auditNote.trim() });
      reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  if (step === 'idle') {
    return (
      <button
        type="button"
        onClick={() => setStep('confirm')}
        className="border border-[#e2e8f0] px-2.5 py-1 text-xs font-medium text-[#991b1b] hover:border-[#fca5a5] hover:bg-[#fef2f2]"
      >
        {buttonLabel}
      </button>
    );
  }

  return (
    <div className="mt-3 border border-[#fca5a5] bg-[#fef2f2] p-4 text-xs text-[#7f1d1d] space-y-3">
      <p className="font-medium">{description}</p>

      {step === 'confirm' ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStep('typed')}
            className="border border-[#991b1b] bg-[#991b1b] px-3 py-1.5 font-medium text-white hover:bg-[#7f1d1d]"
          >
            Continue to typed confirmation
          </button>
          <button
            type="button"
            onClick={reset}
            className="border border-[#cbd5e1] bg-white px-3 py-1.5 font-medium text-[#334155]"
          >
            Cancel
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block font-medium">
              Type <code className="font-mono">{targetName}</code> (or <code className="font-mono">DELETE</code>)
            </span>
            <input
              type="text"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              className="w-full max-w-sm border border-[#fca5a5] bg-white px-3 py-1.5 text-[#0f172a]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Audit note</span>
            <input
              type="text"
              value={auditNote}
              onChange={(e) => setAuditNote(e.target.value)}
              placeholder="Reason for removal"
              className="w-full max-w-sm border border-[#fca5a5] bg-white px-3 py-1.5 text-[#0f172a]"
            />
          </label>
          {error && <p role="alert" className="font-medium text-[#991b1b]">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSubmit()}
              className="border border-[#991b1b] bg-[#991b1b] px-3 py-1.5 font-medium text-white hover:bg-[#7f1d1d] disabled:opacity-50"
            >
              {busy ? 'Processing...' : 'Confirm removal'}
            </button>
            <button
              type="button"
              onClick={reset}
              className="border border-[#cbd5e1] bg-white px-3 py-1.5 font-medium text-[#334155]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
