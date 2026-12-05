import asyncHandler from "../utils/asyncHandler";
import * as service from "../services/quizzes.service";
import { getQuizResults } from "../services/results.service";

export const listPublic = asyncHandler(async (_req, res) => {
  res.json({ success: true, data: await service.listPublicQuizzes() });
});
export const listMine = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.listMyQuizzes(req.auth!) });
});
export const getByCode = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: await service.getQuizByCode(req.params.code, req.auth!),
  });
});
export const get = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: await service.openQuiz(req.params.id as string, req.query.code, req.auth),
  });
});
export const create = asyncHandler(async (req, res) => {
  res.status(201).json({
    success: true,
    message: "Quiz published.",
    data: await service.createQuiz(req.body, req.auth!),
  });
});
export const update = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    message: "Changes saved.",
    data: await service.updateQuiz(req.params.id, req.body, req.auth!),
  });
});
export const remove = asyncHandler(async (req, res) => {
  await service.deleteQuiz(req.params.id, req.auth!);
  res.status(204).send();
});
export const results = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await getQuizResults(req.params.id as string, req.auth!) });
});
