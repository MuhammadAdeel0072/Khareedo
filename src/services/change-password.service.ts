import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { passwordSchema } from "@/lib/validation";
export type ChangePasswordResult = { ok: true } | { ok: false; code: "NO_PASSWORD" | "WRONG_CURRENT" | "INVALID_NEW" | "SAME" };
export async function changePassword(userId: string, currentPassword: string, newPassword: string): Promise<ChangePasswordResult> {
  const parsed = passwordSchema.safeParse(newPassword);
  if (!parsed.success) return { ok: false, code: "INVALID_NEW" };
  const user = await db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user?.passwordHash) return { ok: false, code: "NO_PASSWORD" };
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) return { ok: false, code: "WRONG_CURRENT" };
  if (await bcrypt.compare(parsed.data, user.passwordHash)) return { ok: false, code: "SAME" };
  const passwordHash = await bcrypt.hash(parsed.data, 12);
  await db.user.update({ where: { id: userId }, data: { passwordHash, passwordChangedAt: new Date() } });
  return { ok: true };
}
export async function hasPassword(userId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  return Boolean(u?.passwordHash);
}
