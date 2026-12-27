export interface ProfileData {
  id: string;
  role: "STUDENT" | "TEACHER" | "ADMIN" | "PARENT";
  fullName: string;
  leaderboardVisible: boolean;
  bio: string;
  phone: string;
  email: string;
  dateOfBirth: string; // yyyy-mm-dd
  gender: "" | "MALE" | "FEMALE";
  region: string;
  district: string;
  address: string;
  guardianPhone: string;
  interests: string[];
  preferredLocale: "en" | "uz" | "ru";
  preferredTheme: "light" | "dark";
  avatarUrl: string | null;
  coverUrl: string | null;
  points: number;
  streakDays: number;
}
