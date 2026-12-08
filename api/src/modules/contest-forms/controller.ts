import type { NextFunction, Request, Response } from 'express';
import { notFound } from '../../lib/errors.js';
import { verifyActingUserPassword } from '../../lib/verify-acting-password.js';
import { userActor } from '../../middleware/auth.js';
import * as service from './service.js';
import * as mail from '../mail/deliver.js';
import type { SaveFormInput } from './schema.js';

export async function overview(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.listOverview(actor.organizationId);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function quizzes(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.listContestQuizzes(
      actor.organizationId,
      String(req.query.contestId),
      actor,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function get(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.getForm(actor.organizationId, req.params.id as string);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function registrants(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.listFormRegistrants(actor.organizationId, req.params.id as string);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function registrant(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.getFormRegistrant(
      actor.organizationId,
      req.params.id as string,
      req.params.submissionId as string,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function updateRegistrant(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.updateFormRegistrant(
      actor.organizationId,
      actor.userId,
      req.params.id as string,
      req.params.submissionId as string,
      req.body.answers as Record<string, string | string[] | boolean>,
      actor,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.createForm(
      actor.organizationId,
      actor.userId,
      req.body as SaveFormInput,
      actor,
    );
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.updateForm(
      actor.organizationId,
      actor.userId,
      req.params.id as string,
      req.body as SaveFormInput,
      actor,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function remove(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    await verifyActingUserPassword(actor.userId, req.body.password as string);
    const data = await service.deleteForm(
      actor.organizationId,
      actor.userId,
      req.params.id as string,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function regenerate(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.regenerateLink(
      actor.organizationId,
      actor.userId,
      req.params.id as string,
      actor,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function give(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.giveQuizzes(
      actor.organizationId,
      actor.userId,
      req.params.id as string,
      req.body.activityIds as string[],
      actor,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function publicGet(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await service.publicForm(req.params.slug as string);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createPreviewSession(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const { createPreviewSession: create } = await import('./preview-session.js');
    const data = await create(actor.organizationId, req.body);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function publicPreviewGet(req: Request, res: Response, next: NextFunction) {
  try {
    const { publicPreviewForm } = await import('./preview-session.js');
    const data = await publicPreviewForm(req.params.token as string);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function publicPreviewImage(req: Request, res: Response, next: NextFunction) {
  try {
    const which = req.params.which;
    if (which !== 'contest' && which !== 'sponsor' && which !== 'thank-you') {
      throw notFound('Image not found.');
    }
    const { publicPreviewImage: load } = await import('./preview-session.js');
    const { file, buffer } = await load(req.params.token as string, which);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

export async function publicPreviewFieldImage(req: Request, res: Response, next: NextFunction) {
  try {
    const { publicPreviewFieldImage: load } = await import('./preview-session.js');
    const { file, buffer } = await load(req.params.token as string, req.params.fieldId as string);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

export async function publicImage(req: Request, res: Response, next: NextFunction) {
  try {
    const which = req.params.which;
    if (which !== 'contest' && which !== 'sponsor' && which !== 'thank-you') {
      throw notFound('Image not found.');
    }
    const { file, buffer } = await service.publicImage(req.params.slug as string, which);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

export async function confirmPassword(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    await verifyActingUserPassword(actor.userId, req.body.password as string);
    res.json({ data: { confirmed: true } });
  } catch (err) {
    next(err);
  }
}

export async function publicFieldImage(req: Request, res: Response, next: NextFunction) {
  try {
    const { file, buffer } = await service.publicFieldImage(
      req.params.slug as string,
      req.params.fieldId as string,
    );
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

export async function publicRegister(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await service.register(
      req.params.slug as string,
      req.body.answers as Record<string, string | string[] | boolean>,
    );
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function emailPreview(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await mail.previewRegistrationCopy(
      actor.organizationId,
      req.params.id as string,
      req.body,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function emailTest(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await mail.sendRegistrationTest(actor.organizationId, req.params.id as string, {
      subject: req.body.subject,
      body: req.body.body,
      accountId: req.body.accountId ?? null,
      to: req.body.to as string,
    });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function resendEmail(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await mail.resendRegistrationEmail(
      actor.organizationId,
      req.params.id as string,
      req.params.submissionId as string,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function emailLog(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const map = await mail.latestEmailBySubmission(actor.organizationId, req.params.id as string);
    res.json({
      data: [...map.entries()].map(([submissionId, row]) => ({ submissionId, ...row })),
    });
  } catch (err) {
    next(err);
  }
}
