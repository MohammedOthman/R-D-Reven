import type { Partnership } from '../partnerships/types';
import type { Initiative } from '../initiatives/types';
import type { Action } from '../actions/types';
import type { Decision } from '../decisions/types';
import type { Outcome } from '../outcomes/types';

type DashboardInitiative = Pick<Initiative, 'id' | 'objective' | 'stage'>;

export interface DashboardResponse {
  kpis: {
    activePartnerships: number;
    atRiskPartnerships: number;
    /** Null for a Reviewer, who has no access to initiatives. */
    openInitiatives: number | null;
    pendingDecisions: number;
    reviewsDue: number;
    outcomesAwaitingVerification: number;
  };
  exceptions: {
    atRiskPartnerships: Partnership[];
    blockedInitiatives: DashboardInitiative[];
    blockedActions: Pick<Action, 'id' | 'title'>[];
    rejectedOutcomes: Outcome[];
  };
  reviewsDue: Partnership[];
  pendingDecisions: Decision[];
  initiativesNeedingAttention: DashboardInitiative[];
}
