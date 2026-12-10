import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "../auth/AuthContext";

export type Profile = {
  displayName: string;
  username: string;
  jobTitle: string;
  organization: string;
  avatar: string | null;
};

const EMPTY: Profile = { displayName: "", username: "", jobTitle: "", organization: "", avatar: null };
/** المفتاح القديم (من غير userId): بيتمسح، ومبيتقراش تاني */
const LEGACY_KEY = "sanad_profile";
const profileKey = (userId: string) => `sanad:profile:${userId}`;

type ProfileValue = { profile: Profile; save: (next: Profile) => void };
const ProfileContext = createContext<ProfileValue | null>(null);

/** بيقرأ بروفايل الحساب ده بس، ولو مفيش حساب بيرجع الفاضي */
function readProfile(userId: string | null): Profile {
  if (!userId) return EMPTY;
  try {
    const raw = localStorage.getItem(profileKey(userId));
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Profile>) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

export function ProfileProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  // كل بروفايل محفوظ مع الـ userId بتاعه، فالحساب التاني مبيشوفش صورة الأول
  const [state, setState] = useState<{ userId: string | null; profile: Profile }>(() => ({
    userId,
    profile: readProfile(userId),
  }));

  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_KEY);
    } catch {
      // التخزين مش متاح
    }
  }, []);

  // لو الحساب اتغير، نقرأ بروفايله من غير ما نعرض بروفايل الحساب اللي قبله
  const profile = state.userId === userId ? state.profile : readProfile(userId);

  const save = useCallback(
    (next: Profile) => {
      setState({ userId, profile: next });
      if (!userId) return;
      try {
        localStorage.setItem(profileKey(userId), JSON.stringify(next));
      } catch {
        // الصورة كبيرة أو المساحة خلصت: الحفظ هيفضل في الذاكرة لحد ما الصفحة تتقفل
      }
    },
    [userId],
  );

  const value = useMemo(() => ({ profile, save }), [profile, save]);
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error("useProfile لازم يتستخدم جوا ProfileProvider");
  return ctx;
}
