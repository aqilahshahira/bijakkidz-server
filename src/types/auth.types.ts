import type { ProfileRow } from "./database.types";
import { heartsNow, levelInfo, MAX_HEARTS } from "../services/game.engine";

// Hearts are worked out from the clock, so a heart that has come back by now is already counted.
export function playerStats(row: ProfileRow, now = Date.now()) {
  const h = heartsNow(row.hearts, row.hearts_updated_at, now);
  return {
    hearts: h.hearts,
    maxHearts: MAX_HEARTS,
    nextHeartAt: h.nextHeartAt,
    coins: row.coins,
    xp: row.xp,
    ...levelInfo(row.xp),
  };
}

export function profileResponse(row: ProfileRow) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatar: row.avatar,
    provider: row.provider,
    userType: row.user_type,
    isActive: row.is_active,
    onboarded: row.onboarded,
    schoolLevel: row.school_level,
    stats: playerStats(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
export type AppUser = ReturnType<typeof profileResponse>;
declare global {
  namespace Express {
    interface Request {
      auth?: AppUser;
    }
  }
}
