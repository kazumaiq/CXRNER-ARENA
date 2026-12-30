import type { AuthUser } from "../../shared/types";

type Profile = Pick<AuthUser, "displayName" | "bio" | "genres" | "collabOpen">;
export type ProfileDraft = Partial<Omit<Profile, "genres"> & { genres: string }>;

// Telegram names can be outside the editor's limits. Don't submit unchanged
// fields when saving a bio, or overwrite changes made in another session.
export function profileChanges(user: Profile, draft: ProfileDraft) {
  const patch: Partial<Profile> = {};
  if (draft.bio !== undefined && draft.bio !== user.bio) {
    if (draft.bio.length > 240) return { error: "В био можно указать до 240 символов." };
    patch.bio = draft.bio;
  }
  if (draft.displayName !== undefined && draft.displayName !== user.displayName) {
    const name = draft.displayName.trim();
    if (name.length < 2 || name.length > 40) return { error: "В имени должно быть от 2 до 40 символов." };
    if (name !== user.displayName) patch.displayName = name;
  }
  if (draft.genres !== undefined) {
    const genres = draft.genres.split(",").map(s => s.trim()).filter(Boolean);
    if (genres.length > 8 || genres.some(s => s.length > 32)) {
      return { error: "Укажи до 8 жанров, каждый до 32 символов." };
    }
    if (JSON.stringify(genres) !== JSON.stringify(user.genres)) patch.genres = genres;
  }
  if (draft.collabOpen !== undefined && draft.collabOpen !== user.collabOpen) patch.collabOpen = draft.collabOpen;
  return { patch };
}
