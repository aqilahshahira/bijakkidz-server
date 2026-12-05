import asyncHandler from "../utils/asyncHandler";
import * as sessions from "../services/sessions.service";
import * as play from "../services/play.service";

export const start = asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: await sessions.startSession(req.body, req.auth!) });
});
export const answer = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await sessions.answer(req.params.id as string, req.body, req.auth!) });
});
export const guestStart = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await play.guestStart(req.body) });
});
export const guestAnswer = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await play.guestAnswer(req.body) });
});
