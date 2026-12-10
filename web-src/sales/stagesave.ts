/**
 * Saving a stage change over a slow connection: the new stage is shown at once, one save per lead runs at a time,
 * and the old stage comes back if the server does not accept it. Pure, so it can be tested without a page.
 */
import type { Claim } from './types.js';

/** The claim as the server will return it once the move to `status` is saved. `followUpDay` applies to Follow Up only. */
export function withStage(claim: Claim, status: string, followUpDay: string, now: number): Claim {
  const followUp = status === 'Follow Up';
  return {
    ...claim,
    status,
    next: followUp ? followUpDay : '',
    last: now,
    history: [...claim.history, { s: status, t: now }],
    verified: 0,
    verifiedAt: null,
    verifiedBy: null,
    verificationNote: null,
  };
}

/** `current` with the stage fields of `before` again. Notes added while the save was running are kept. */
export function restoreStage(current: Claim, before: Claim): Claim {
  const { status, next, last, history, verified, verifiedAt, verifiedBy, verificationNote } = before;
  return { ...current, status, next, last, history, verified, verifiedAt, verifiedBy, verificationNote };
}

export interface StageSave<T> {
  /** Puts the new stage on screen. */
  show: () => void;
  send: () => Promise<T>;
  /** Takes the server's answer. */
  keep: (saved: T) => void;
  /** Puts the old stage back and says why. */
  undo: (error: unknown) => void;
}

export interface StageSaver {
  isSaving(claimId: string): boolean;
  /** False, with nothing done, while an earlier change to this claim is still being saved. */
  save<T>(claimId: string, steps: StageSave<T>): boolean;
}

export function createStageSaver(): StageSaver {
  const saving = new Set<string>();
  return {
    isSaving: (claimId) => saving.has(claimId),
    save<T>(claimId: string, steps: StageSave<T>): boolean {
      if (saving.has(claimId)) return false;
      saving.add(claimId);
      steps.show();
      steps.send().then(
        (saved) => {
          saving.delete(claimId);
          steps.keep(saved);
        },
        (error: unknown) => {
          saving.delete(claimId);
          steps.undo(error);
        },
      );
      return true;
    },
  };
}
