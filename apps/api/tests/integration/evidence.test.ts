import { beforeEach, describe, expect, it } from 'vitest';
import { auditActions, createWorkspace, hasTestDatabase, prisma, type Workspace } from './helpers';
import { raceBehindLock } from './race';
import { ContributionsService } from '../../src/modules/evidence-outcomes/contributions/contributions.service';
import { EvidenceService } from '../../src/modules/evidence-outcomes/evidence/evidence.service';
import { touchOutcomesForProof } from '../../src/modules/evidence-outcomes/outcome-proof';
import { OutcomesService } from '../../src/modules/evidence-outcomes/outcomes/outcomes.service';

const outcomes = new OutcomesService();
const evidence = new EvidenceService();
const contributions = new ContributionsService();

const refusal = (reason: string) => ({ response: { reason } });
const observedAt = '2026-01-01';

describe.skipIf(!hasTestDatabase)(
  'Outcomes and their proof against Postgres',
  { timeout: 20_000 },
  () => {
    let ws: Workspace;
    let admin: { id: string };
    beforeEach(async () => {
      ws = await createWorkspace();
      admin = await ws.member('ADMIN');
    });

    const read = (id: string) => prisma.outcome.findUniqueOrThrow({ where: { id } });
    const draft = (by = ws.manager.id) =>
      outcomes.create(
        ws.tenantId,
        { partnershipId: ws.partnership.id, type: 'Revenue', claimedResult: 'Grew' },
        by,
      );
    const prove = (outcomeId: string, by = ws.manager.id) =>
      evidence.create(ws.tenantId, { outcomeId, source: 's', observedAt }, by);
    const contribute = (outcomeId: string, by = ws.manager.id, actorId?: string) =>
      contributions.create(
        ws.tenantId,
        { outcomeId, type: 't', narrative: 'n', observedAt, actorId },
        by,
      );
    /** Sends the change with the version currently stored. */
    const patch = async (
      id: string,
      change: Omit<Parameters<typeof outcomes.update>[2], 'version'>,
      by: string,
    ) => outcomes.update(ws.tenantId, id, { version: (await read(id)).version, ...change }, by);
    const submit = (id: string, by = ws.manager.id, verifierId = ws.reviewer.id) =>
      patch(id, { status: 'SUBMITTED', verifierId }, by);
    const pdf = () => ({
      filename: 'a.pdf',
      mimetype: 'application/pdf',
      buffer: Buffer.from('file'),
    });

    it('completes the pilot workflow and records who submitted and who verified', async () => {
      const outcome = await draft(ws.owner.id);
      expect(outcome.contentEditorIds).toEqual([ws.owner.id]);
      const record = await prove(outcome.id, ws.owner.id);
      await evidence.attachFile(ws.tenantId, record.id, pdf(), ws.owner.id);
      const submitted = await submit(outcome.id, ws.owner.id);
      expect(submitted).toMatchObject({ submittedById: ws.owner.id, verifiedById: null });
      // The note stays optional when verifying.
      const verified = await patch(outcome.id, { status: 'VERIFIED' }, ws.reviewer.id);
      expect(verified).toMatchObject({ status: 'VERIFIED', verifiedById: ws.reviewer.id });
      expect(verified.verifiedAt).toBeInstanceOf(Date);
    });

    it('names the person who verified, not the person who was asked to', async () => {
      const outcome = await draft();
      await prove(outcome.id);
      await submit(outcome.id);
      expect(await patch(outcome.id, { status: 'VERIFIED' }, admin.id)).toMatchObject({
        verifierId: ws.reviewer.id,
        verifiedById: admin.id,
      });
    });

    it('starts each submission without the last verifier’s answer', async () => {
      const outcome = await draft();
      const returned = await (async () => {
        await submit(outcome.id);
        return patch(
          outcome.id,
          { status: 'VERIFICATION_REQUIRED', verifierDisposition: 'Need more' },
          ws.reviewer.id,
        );
      })();
      expect(returned).toMatchObject({
        verifierDisposition: 'Need more',
        verifiedAt: null,
        verifiedById: null,
      });
      expect(await patch(outcome.id, { status: 'SUBMITTED' }, ws.owner.id)).toMatchObject({
        submittedById: ws.owner.id,
        verifierDisposition: null,
        rejectionReason: null,
        verifiedAt: null,
        verifiedById: null,
      });
    });

    it('bars everyone behind an outcome from verifying it or being asked to', async () => {
      const parts: Record<string, (outcomeId: string, by: string) => Promise<unknown>> = {
        'edited the claim': (id, by) => patch(id, { claimedResult: 'Grew more' }, by),
        'added evidence': prove,
        'uploaded a file': async (id, by) =>
          evidence.attachFile(ws.tenantId, (await prove(id)).id, pdf(), by),
        'replaced evidence': async (id, by) =>
          evidence.replace(ws.tenantId, (await prove(id)).id, { source: 'b', observedAt }, by),
        'recorded a contribution': contribute,
        'is credited with a contribution': (id, by) => contribute(id, ws.manager.id, by),
        'edited a contribution that someone else edited last': async (id, by) => {
          const { id: contributionId } = await contribute(id);
          const edit = (version: number, narrative: string, editor: string) =>
            contributions.update(ws.tenantId, contributionId, { version, narrative }, editor);
          await edit(1, 'b', by);
          await edit(2, 'c', ws.manager.id);
        },
        'added evidence to its contribution': async (id, by) =>
          evidence.create(
            ws.tenantId,
            { contributionId: (await contribute(id)).id, source: 's', observedAt },
            by,
          ),
      };
      for (const [part, take] of Object.entries(parts)) {
        const outcome = await draft();
        await prove(outcome.id);
        await take(outcome.id, admin.id);
        await expect(submit(outcome.id, ws.manager.id, admin.id), part).rejects.toMatchObject(
          refusal('evidence.verifierInvolved'),
        );
        await submit(outcome.id);
        await expect(
          patch(outcome.id, { verifierId: admin.id }, ws.manager.id),
          part,
        ).rejects.toMatchObject(refusal('evidence.verifierInvolved'));
        await expect(
          patch(outcome.id, { status: 'VERIFIED' }, admin.id),
          part,
        ).rejects.toMatchObject({ status: 403, ...refusal('evidence.ownVerification') });
      }
    });

    it('refuses evidence that ties an outcome to a contribution made for something else', async () => {
      const outcome = await draft();
      const elsewhere = await contributions.create(
        ws.tenantId,
        { partnershipId: ws.partnership.id, type: 't', narrative: 'n', observedAt },
        ws.owner.id,
      );
      const both = { outcomeId: outcome.id, contributionId: elsewhere.id };
      await expect(
        evidence.create(ws.tenantId, { ...both, source: 's', observedAt }, ws.manager.id),
      ).rejects.toMatchObject(refusal('evidence.contributionElsewhere'));

      // Rows written before that was refused still bar the author and lock the text.
      await prisma.evidence.create({
        data: {
          ...both,
          tenantId: ws.tenantId,
          source: 's',
          observedAt: new Date(observedAt),
          createdById: ws.manager.id,
          updatedById: ws.manager.id,
        },
      });
      await submit(outcome.id);
      await expect(
        contributions.update(
          ws.tenantId,
          elsewhere.id,
          { version: 1, narrative: 'rewritten' },
          ws.owner.id,
        ),
      ).rejects.toMatchObject(refusal('evidence.outcomeLocked'));
      await expect(patch(outcome.id, { status: 'VERIFIED' }, ws.owner.id)).rejects.toMatchObject({
        status: 403,
      });
    });

    it('bars whoever submitted an outcome from verifying it', async () => {
      const outcome = await draft();
      await prove(outcome.id);
      await expect(submit(outcome.id, admin.id, admin.id)).rejects.toMatchObject(
        refusal('evidence.verifierInvolved'),
      );
      await submit(outcome.id, admin.id);
      for (const status of ['VERIFIED', 'REJECTED', 'VERIFICATION_REQUIRED'] as const) {
        await expect(
          patch(outcome.id, { status, rejectionReason: 'r', verifierDisposition: 'd' }, admin.id),
        ).rejects.toMatchObject(refusal('evidence.ownVerification'));
      }
    });

    it('freezes proof while an outcome is with its verifier and after the decision', async () => {
      const outcome = await draft();
      const direct = await prove(outcome.id);
      const contribution = await contribute(outcome.id);
      const viaContribution = await evidence.create(
        ws.tenantId,
        { contributionId: contribution.id, source: 's', observedAt },
        ws.manager.id,
      );
      const { tenantId } = ws;
      const by = ws.manager.id;
      const attempts: Record<string, () => Promise<unknown>> = {
        'evidence create': () => prove(outcome.id),
        'evidence create through a contribution': () =>
          evidence.create(
            tenantId,
            { contributionId: contribution.id, source: 's', observedAt },
            by,
          ),
        'file upload': () => evidence.attachFile(tenantId, direct.id, pdf(), by),
        'file upload through a contribution': () =>
          evidence.attachFile(tenantId, viaContribution.id, pdf(), by),
        'evidence replace': () =>
          evidence.replace(tenantId, direct.id, { source: 'swapped', observedAt }, by),
        'contribution create': () => contribute(outcome.id),
        'contribution update': () =>
          contributions.update(tenantId, contribution.id, { version: 1, narrative: 'new' }, by),
      };
      const allRefused = async (when: string) => {
        const before = await read(outcome.id);
        for (const [name, attempt] of Object.entries(attempts)) {
          await expect(attempt(), `${name} while ${when}`).rejects.toMatchObject({
            status: 422,
            ...refusal('evidence.outcomeLocked'),
          });
        }
        expect(await read(outcome.id)).toEqual(before);
        expect(await prisma.evidence.count({ where: { tenantId } })).toBe(2);
        expect(await prisma.evidenceFile.count({ where: { tenantId } })).toBe(0);
      };
      await submit(outcome.id);
      await allRefused('submitted');
      await patch(outcome.id, { status: 'VERIFIED' }, ws.reviewer.id);
      await allRefused('verified');
    });

    it('raises the outcome version with every change to its proof', async () => {
      const { tenantId } = ws;
      const by = ws.manager.id;
      const outcome = await draft();
      const steps = [
        () => prove(outcome.id),
        async () => {
          const [first] = await evidence.list(tenantId, { outcomeId: outcome.id });
          await evidence.attachFile(tenantId, first!.id, pdf(), by);
          await evidence.replace(tenantId, first!.id, { source: 'b', observedAt }, by);
        },
        () => contribute(outcome.id),
        async () => {
          const [contribution] = await contributions.list(tenantId, { outcomeId: outcome.id });
          await contributions.update(
            tenantId,
            contribution!.id,
            { version: 1, narrative: 'b' },
            by,
          );
          expect(await auditActions(contribution!.id)).toEqual([
            'contribution_created',
            'contribution_updated',
          ]);
        },
      ];
      const versions: number[] = [];
      for (const step of steps) {
        await step();
        versions.push((await read(outcome.id)).version);
      }
      expect(versions).toEqual([2, 4, 5, 6]);

      // A refused contribution edit must not leave a bump behind.
      const [contribution] = await contributions.list(tenantId, { outcomeId: outcome.id });
      await expect(
        contributions.update(tenantId, contribution!.id, { version: 1, narrative: 'late' }, by),
      ).rejects.toMatchObject({ status: 409 });
      expect((await read(outcome.id)).version).toBe(6);
    });

    it('refuses evidence that was waiting while the outcome was submitted', async () => {
      const outcome = await draft();
      const result = await raceBehindLock(
        (tx) => tx.$queryRaw`SELECT 1 FROM "outcomes" WHERE "id" = ${outcome.id} FOR UPDATE`,
        (tx) =>
          tx.outcome.update({
            where: { id: outcome.id },
            data: { status: 'SUBMITTED', version: { increment: 1 } },
          }),
        () => prove(outcome.id),
      );
      expect(result).toMatchObject({
        status: 'rejected',
        reason: refusal('evidence.outcomeLocked'),
      });
      expect(await prisma.evidence.count({ where: { outcomeId: outcome.id } })).toBe(0);
    });

    it('gives a conflict to a submission whose verifier supplied evidence in the meantime', async () => {
      const outcome = await draft();
      const result = await raceBehindLock(
        (tx) => touchOutcomesForProof(tx, ws.tenantId, [outcome.id], admin.id),
        (tx) =>
          tx.evidence.create({
            data: {
              tenantId: ws.tenantId,
              outcomeId: outcome.id,
              source: 's',
              observedAt: new Date(observedAt),
              createdById: admin.id,
              updatedById: admin.id,
            },
          }),
        () => submit(outcome.id, ws.manager.id, admin.id),
      );
      expect(result).toMatchObject({ status: 'rejected', reason: { status: 409 } });
      expect((await read(outcome.id)).status).toBe('DRAFT');
    });

    it('requires a reason to reject or send back, and refuses an empty change', async () => {
      const outcome = await draft();
      await submit(outcome.id);
      const { version } = await read(outcome.id);
      const by = ws.reviewer.id;
      await expect(patch(outcome.id, { status: 'REJECTED' }, by)).rejects.toMatchObject(
        refusal('evidence.rejectionNeedsReason'),
      );
      await expect(
        patch(outcome.id, { status: 'VERIFICATION_REQUIRED' }, by),
      ).rejects.toMatchObject(refusal('evidence.moreEvidenceNeedsReason'));
      await expect(patch(outcome.id, {}, by)).rejects.toMatchObject({ status: 403 });
      await expect(patch(outcome.id, { verifierDisposition: 'x' }, by)).rejects.toMatchObject({
        status: 403,
      });
      await expect(patch(outcome.id, {}, ws.manager.id)).rejects.toMatchObject(
        refusal('execution.nothingToChange'),
      );
      expect((await read(outcome.id)).version).toBe(version);
    });

    it('keeps value and unit together across separate edits, and clears them together', async () => {
      const outcome = await draft();
      const by = ws.manager.id;
      await expect(patch(outcome.id, { value: '5' }, by)).rejects.toMatchObject(
        refusal('evidence.valueNeedsUnit'),
      );
      await patch(outcome.id, { value: '99999999999999.9999', unit: 'SAR' }, by);
      expect(String((await patch(outcome.id, { value: '.5' }, by)).value)).toBe('0.5');
      await expect(patch(outcome.id, { unit: null }, by)).rejects.toMatchObject(
        refusal('evidence.valueNeedsUnit'),
      );
      expect(await patch(outcome.id, { value: null, unit: null }, by)).toMatchObject({
        value: null,
        unit: null,
      });
    });

    it('refuses an initiative from another partnership', async () => {
      const partner = await prisma.partner.create({
        data: { ...ws.by, tenantId: ws.tenantId, legalName: 'P2', displayName: 'P2' },
      });
      const other = await prisma.partnership.create({
        data: { ...ws.by, tenantId: ws.tenantId, partnerId: partner.id },
      });
      const initiative = await prisma.initiative.create({
        data: { ...ws.by, tenantId: ws.tenantId, partnershipId: other.id, objective: 'o' },
      });
      await expect(
        outcomes.create(
          ws.tenantId,
          {
            partnershipId: ws.partnership.id,
            initiativeId: initiative.id,
            type: 't',
            claimedResult: 'c',
          },
          ws.manager.id,
        ),
      ).rejects.toMatchObject({
        status: 422,
        ...refusal('execution.initiativeOtherPartnership'),
      });
    });
  },
);
