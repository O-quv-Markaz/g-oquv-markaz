import {
  AudioLines, Briefcase, Building2, Camera, ClipboardCheck, Code2, CircleHelp, Compass, Crown, FileText, Gamepad2, Globe,
  GraduationCap, Headphones, Heart, Laptop, Layers, ListChecks, Megaphone, MessageCircle, Mic, Moon, Music, PartyPopper,
  PenLine, Plane, Presentation, Puzzle, School, Send, Smartphone, Sparkles, SpellCheck, Sprout, Store, Sun, Sunrise, TrendingUp,
  Users, Video, BookOpen, Map as MapIcon, type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

type Glyph = { icon?: LucideIcon; text?: string };
const g = (icon: LucideIcon): Glyph => ({ icon });
const tx = (text: string): Glyph => ({ text });

/** Glyph per question/option, drawn on a clay tile. */
export const GLYPHS: Record<string, Record<string, Glyph>> = {
  reasons: { abroad: g(Plane), job: g(Briefcase), exam: g(ClipboardCheck), university: g(Building2), travel: g(MapIcon), foreigners: g(Globe), school: g(School), it: g(Laptop), fun: g(PartyPopper) },
  currentLevel: { beginner: g(Sprout), A1: tx("A1"), A2: tx("A2"), B1: tx("B1"), B2: tx("B2"), C1: tx("C1"), unknown: g(CircleHelp) },
  targetLevel: { A2: tx("A2"), B1: tx("B1"), B2: tx("B2"), C1: tx("C1"), fluent: g(Crown) },
  futureGoal: { study_abroad: g(GraduationCap), work_abroad: g(Plane), job_uz: g(TrendingUp), business: g(Store), teacher: g(Presentation), it_career: g(Code2), other: g(PenLine) },
  skills: { speaking: g(Mic), listening: g(Headphones), reading: g(BookOpen), writing: g(PenLine), vocabulary: g(SpellCheck), grammar: g(Puzzle), pronunciation: g(AudioLines) },
  learningStyle: { videos: g(Video), games: g(Gamepad2), flashcards: g(Layers), texts: g(FileText), speaking: g(MessageCircle), music: g(Music), quizzes: g(ListChecks) },
  priorStudy: { never: g(Sprout), school: g(School), course: g(Users), self: g(Smartphone) },
  weeklyTime: { lt2: tx("<2h"), "2to4": tx("2-4h"), "4to7": tx("4-7h"), "7plus": tx("7h+") },
  studyTime: { morning: g(Sunrise), afternoon: g(Sun), evening: g(Moon) },
  dailyGoal: { "10": tx("10"), "15": tx("15"), "20": tx("20"), "30": tx("30") },
  source: { instagram: g(Camera), telegram: g(Send), friends: g(Heart), school: g(School), poster: g(Megaphone), other: g(Sparkles) },
};
void Compass;

export function glyphNode(q: string, id: string, size: number): ReactNode {
  const gl = GLYPHS[q]?.[id];
  if (!gl) return null;
  if (gl.text) return <span className="font-display font-bold leading-none" style={{ fontSize: size * 0.34 }}>{gl.text}</span>;
  const I = gl.icon!;
  return <I style={{ width: size * 0.5, height: size * 0.5 }} strokeWidth={2.3} />;
}
