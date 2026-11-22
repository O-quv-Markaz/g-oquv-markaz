import type { ProfileData } from "@/components/profile/types";
import type { CurrentUser } from "./session";

export function toProfileData(u: CurrentUser): ProfileData {
  let interests: string[] = [];
  try { interests = JSON.parse(u.interests); } catch { /* keep empty */ }
  return {
    id: u.id,
    role: u.role as ProfileData["role"],
    fullName: u.fullName,
    leaderboardVisible: u.leaderboardVisible,
    bio: u.bio ?? "",
    phone: u.phone,
    email: u.email ?? "",
    dateOfBirth: u.dateOfBirth ? u.dateOfBirth.toISOString().slice(0, 10) : "",
    gender: (u.gender as ProfileData["gender"]) ?? "",
    region: u.region,
    district: u.district,
    address: u.address ?? "",
    guardianPhone: u.guardianPhone ?? "",
    interests,
    preferredLocale: u.preferredLocale as ProfileData["preferredLocale"],
    preferredTheme: u.preferredTheme as ProfileData["preferredTheme"],
    avatarUrl: u.avatarUrl,
    coverUrl: u.coverUrl,
    points: u.points,
    streakDays: u.streakDays,
  };
}
