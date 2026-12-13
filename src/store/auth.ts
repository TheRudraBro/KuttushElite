import { create } from "zustand";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { toast } from "sonner";
import { auth, db, googleProvider } from "@/lib/firebase";
import {
  clearFailedAttempts,
  getCurrentDevice,
  getLockoutRemainingSeconds,
  handleDeviceLoginCheck,
  normalizeUsername,
  recordFailedAttempt,
  sha256Hex,
  validateUsername,
  verifyTotpCode,
  type KnownDevice,
} from "@/lib/security";
import { validateEmailAddress } from "@/lib/validation";
import type { UserProfile } from "@/lib/types";

export interface ExtendedUserProfile extends UserProfile {
  username?: string;
  twoFactorEnabled?: boolean;
  twoFactorSecret?: string;
  twoFactorBackupHashes?: string[];
  knownDevices?: KnownDevice[];
}

interface AuthState {
  user: User | null;
  profile: ExtendedUserProfile | null;
  isAdmin: boolean;
  ready: boolean;
  pending2FA: boolean;
  init: () => () => void;
  signIn: (identifier: string, password: string) => Promise<{ requires2FA: boolean }>;
  resendVerification: (identifier: string, password: string) => Promise<string>;
  verifyTwoFactor: (code: string) => Promise<void>;
  cancelTwoFactor: () => Promise<void>;
  enableTwoFactor: (secret: string, code: string, backupCodes: string[]) => Promise<void>;
  disableTwoFactor: () => Promise<void>;
  signUp: (name: string, username: string, email: string, password: string) => Promise<string>;
  google: () => Promise<{ requires2FA: boolean }>;
  reset: (identifier: string) => Promise<string>;
  logout: () => Promise<void>;
}

const inflight = new Map<string, Promise<void>>();
let isRegistering = false;

function isUnverifiedPasswordUser(user: User): boolean {
  const usesPassword = user.providerData.some((p) => p.providerId === "password");
  return usesPassword && !user.emailVerified;
}

function ensureProfile(u: User, extra?: { name?: string; username?: string }) {
  const existing = inflight.get(u.uid);
  if (existing) return existing;
  const p = (async () => {
    const ref = doc(db, "users", u.uid);
    const snap = await getDoc(ref);
    const dev = getCurrentDevice();
    const nowIso = new Date().toISOString();
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: u.uid,
        name: u.displayName || extra?.name || "",
        username: extra?.username || "",
        email: u.email || "",
        phone: "",
        photoURL: u.photoURL || "",
        role: "customer",
        disabled: false,
        twoFactorEnabled: false,
        knownDevices: [{ id: dev.id, label: dev.label, firstSeen: nowIso, lastSeen: nowIso }],
        createdAt: serverTimestamp(),
      });
    }
  })().finally(() => setTimeout(() => inflight.delete(u.uid), 2000));
  inflight.set(u.uid, p);
  return p;
}

async function resolveIdentifierToEmail(identifier: string): Promise<string> {
  const trimmed = identifier.trim();
  if (trimmed.includes("@")) {
    return trimmed.toLowerCase();
  }
  const username = normalizeUsername(trimmed);
  const uErr = validateUsername(username);
  if (uErr) {
    throw new Error("Invalid username or password.");
  }
  const snap = await getDoc(doc(db, "usernames", username));
  if (!snap.exists() || !snap.data()?.email) {
    throw new Error("Invalid username or password.");
  }
  return String(snap.data().email).toLowerCase();
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  profile: null,
  isAdmin: false,
  ready: false,
  pending2FA: false,

  init: () => {
    let unsubProfile = () => {};
    const unsub = onAuthStateChanged(auth, async (user) => {
      unsubProfile();
      if (!user) {
        set({ user: null, profile: null, isAdmin: false, pending2FA: false, ready: true });
        return;
      }

      // Block unverified email/password accounts from holding an active session
      if (isUnverifiedPasswordUser(user)) {
        if (isRegistering) return;
        await signOut(auth);
        set({ user: null, profile: null, isAdmin: false, pending2FA: false, ready: true });
        return;
      }

      set({ user, ready: false });
      try {
        const token = await user.getIdTokenResult(true);
        const claimAdmin = token.claims.admin === true;
        await ensureProfile(user);
        unsubProfile = onSnapshot(
          doc(db, "users", user.uid),
          (s) => {
            const profile = s.exists()
              ? ({ ...s.data(), uid: s.id } as ExtendedUserProfile)
              : null;
            if (profile?.disabled) {
              toast.error("This account has been disabled. Contact support.");
              signOut(auth);
              return;
            }
            const isAdmin = claimAdmin || profile?.role === "admin";
            const needs2FA = Boolean(profile?.twoFactorEnabled && profile?.twoFactorSecret);
            const alreadyVerifiedSession =
              sessionStorage.getItem(`orbric_2fa_ok_${user.uid}`) === "1";

            if (needs2FA && !alreadyVerifiedSession) {
              set({ profile, isAdmin, pending2FA: true, ready: true });
            } else {
              set({ profile, isAdmin, pending2FA: false, ready: true });
            }
          },
          (e) => {
            console.error("Profile snapshot failed", e);
            set({ isAdmin: claimAdmin, ready: true });
          }
        );
      } catch (e) {
        console.error("Auth init failed", e);
        set({ ready: true });
      }
    });
    return () => {
      unsub();
      unsubProfile();
    };
  },

  signIn: async (identifier, password) => {
    const locked = getLockoutRemainingSeconds(identifier);
    if (locked > 0) {
      throw new Error(`Too many failed attempts. Please wait ${locked} seconds before trying again.`);
    }

    let cred;
    let email = "";
    try {
      email = await resolveIdentifierToEmail(identifier);
      cred = await signInWithEmailAndPassword(auth, email, password);
      clearFailedAttempts(identifier);
      clearFailedAttempts(email);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      const isAuthFailure =
        code.startsWith("auth/invalid-") ||
        code === "auth/wrong-password" ||
        code === "auth/user-not-found" ||
        (err as Error).message === "Invalid username or password.";

      if (isAuthFailure) {
        const { lockedSeconds, remainingAttempts } = recordFailedAttempt(identifier);
        if (lockedSeconds > 0) {
          throw new Error(
            `Account temporarily locked after 3 failed attempts. Try again in ${Math.ceil(lockedSeconds / 60)} minute(s).`
          );
        }
        throw new Error(
          `Invalid credentials. ${remainingAttempts} attempt${remainingAttempts === 1 ? "" : "s"} remaining before lockout.`
        );
      }
      throw err;
    }

    // Enforce email verification before allowing access
    if (isUnverifiedPasswordUser(cred.user)) {
      await signOut(auth);
      throw new Error("EMAIL_NOT_VERIFIED");
    }

    const snap = await getDoc(doc(db, "users", cred.user.uid));
    const prof = snap.exists() ? (snap.data() as ExtendedUserProfile) : undefined;
    const needs2FA = Boolean(prof?.twoFactorEnabled && prof?.twoFactorSecret);

    if (needs2FA) {
      sessionStorage.removeItem(`orbric_2fa_ok_${cred.user.uid}`);
      set({ pending2FA: true });
      return { requires2FA: true };
    }

    const isNewDevice = await handleDeviceLoginCheck({
      uid: cred.user.uid,
      email: cred.user.email || email,
      name: prof?.name || cred.user.displayName || "",
      phone: prof?.phone,
      knownDevices: prof?.knownDevices,
    });
    if (isNewDevice) {
      toast.warning("New device login detected! A security alert has been sent.");
    }

    return { requires2FA: false };
  },

  resendVerification: async (identifier, password) => {
    const email = await resolveIdentifierToEmail(identifier);
    isRegistering = true;
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      if (cred.user.emailVerified) {
        return email;
      }
      await sendEmailVerification(cred.user);
      await signOut(auth);
      return email;
    } finally {
      isRegistering = false;
    }
  },

  verifyTwoFactor: async (code) => {
    const { user, profile } = get();
    if (!user || !profile?.twoFactorSecret) {
      throw new Error("No active two-factor challenge.");
    }

    const clean = code.trim();
    let valid = await verifyTotpCode(profile.twoFactorSecret, clean);

    // Check single-use backup recovery code if TOTP did not match
    if (!valid && Array.isArray(profile.twoFactorBackupHashes)) {
      const hashed = await sha256Hex(clean.toUpperCase());
      if (profile.twoFactorBackupHashes.includes(hashed)) {
        valid = true;
        const remaining = profile.twoFactorBackupHashes.filter((h) => h !== hashed);
        await updateDoc(doc(db, "users", user.uid), {
          twoFactorBackupHashes: remaining,
        });
        toast.info("Signed in using a one-time backup recovery code.");
      }
    }

    if (!valid) {
      throw new Error("Invalid 6-digit verification code. Please try again.");
    }

    sessionStorage.setItem(`orbric_2fa_ok_${user.uid}`, "1");
    set({ pending2FA: false });

    const isNewDevice = await handleDeviceLoginCheck({
      uid: user.uid,
      email: user.email || profile.email,
      name: profile.name || user.displayName || "",
      phone: profile.phone,
      knownDevices: profile.knownDevices,
    });
    if (isNewDevice) {
      toast.warning("New device login detected! A security alert has been sent.");
    }
  },

  cancelTwoFactor: async () => {
    const uid = get().user?.uid;
    if (uid) sessionStorage.removeItem(`orbric_2fa_ok_${uid}`);
    set({ pending2FA: false });
    await signOut(auth);
  },

  enableTwoFactor: async (secret, code, backupCodes) => {
    const { user } = get();
    if (!user) throw new Error("You must be signed in.");
    const ok = await verifyTotpCode(secret, code);
    if (!ok) {
      throw new Error("Invalid 6-digit code from your authenticator app.");
    }
    const backupHashes = await Promise.all(backupCodes.map((c) => sha256Hex(c.toUpperCase())));
    await updateDoc(doc(db, "users", user.uid), {
      twoFactorEnabled: true,
      twoFactorSecret: secret,
      twoFactorBackupHashes: backupHashes,
    });
    sessionStorage.setItem(`orbric_2fa_ok_${user.uid}`, "1");
  },

  disableTwoFactor: async () => {
    const { user } = get();
    if (!user) throw new Error("You must be signed in.");
    await updateDoc(doc(db, "users", user.uid), {
      twoFactorEnabled: false,
      twoFactorSecret: "",
      twoFactorBackupHashes: [],
    });
    sessionStorage.removeItem(`orbric_2fa_ok_${user.uid}`);
  },

  signUp: async (name, rawUsername, email, password) => {
    const username = normalizeUsername(rawUsername);
    const uErr = validateUsername(username);
    if (uErr) throw new Error(uErr);

    const normalizedEmail = email.trim().toLowerCase();
    const emailErr = validateEmailAddress(normalizedEmail);
    if (emailErr) throw new Error(emailErr);

    // Check username availability before creating Auth user
    const usernameRef = doc(db, "usernames", username);
    const existingUsername = await getDoc(usernameRef);
    if (existingUsername.exists()) {
      throw new Error("This username is already taken. Please choose another.");
    }

    isRegistering = true;
    try {
      const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
      await updateProfile(cred.user, { displayName: name.trim() });
      await ensureProfile(cred.user, { name: name.trim(), username });
      await updateDoc(doc(db, "users", cred.user.uid), {
        name: name.trim(),
        username,
      });
      await setDoc(usernameRef, {
        uid: cred.user.uid,
        email: normalizedEmail,
        createdAt: serverTimestamp(),
      });

      // Send verification email and sign out until verified
      await sendEmailVerification(cred.user);
      await signOut(auth);
      set({ user: null, profile: null, isAdmin: false, pending2FA: false, ready: true });
      return normalizedEmail;
    } finally {
      isRegistering = false;
    }
  },

  google: async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    await ensureProfile(cred.user);
    const snap = await getDoc(doc(db, "users", cred.user.uid));
    const prof = snap.exists() ? (snap.data() as ExtendedUserProfile) : undefined;
    const needs2FA = Boolean(prof?.twoFactorEnabled && prof?.twoFactorSecret);

    if (needs2FA) {
      sessionStorage.removeItem(`orbric_2fa_ok_${cred.user.uid}`);
      set({ pending2FA: true });
      return { requires2FA: true };
    }

    const isNewDevice = await handleDeviceLoginCheck({
      uid: cred.user.uid,
      email: cred.user.email || "",
      name: prof?.name || cred.user.displayName || "",
      phone: prof?.phone,
      knownDevices: prof?.knownDevices,
    });
    if (isNewDevice) {
      toast.warning("New device login detected! A security alert has been sent.");
    }

    return { requires2FA: false };
  },

  reset: async (identifier) => {
    const email = await resolveIdentifierToEmail(identifier);
    await sendPasswordResetEmail(auth, email);
    clearFailedAttempts(identifier);
    clearFailedAttempts(email);
    return email;
  },

  logout: async () => {
    const uid = get().user?.uid;
    if (uid) sessionStorage.removeItem(`orbric_2fa_ok_${uid}`);
    set({ pending2FA: false });
    await signOut(auth);
  },
}));