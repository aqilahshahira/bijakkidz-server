import asyncHandler from "../utils/asyncHandler";
import * as service from "../services/attempts.service";

export const listMine = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.listMyAttempts(req.auth!) });
});
