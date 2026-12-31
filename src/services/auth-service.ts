/**
 * Authentication service for Firebase
 */

import { 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged, 
  User as FirebaseUser,
  UserCredential,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword as firebaseSignInWithEmailAndPassword,
  sendPasswordResetEmail,
  getAdditionalUserInfo
} from 'firebase/auth';
import { auth, googleProvider } from '../config/firebase-config.js';
import { trackEvent, setUserId } from './analytics.js';
import { abandonGuestAttribution, firstTouchEventParams } from './attribution.js';

export interface AuthState {
  user: FirebaseUser | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

let authState: AuthState = {
  user: null,
  token: null,
  isAuthenticated: false,
  isLoading: true
};

// Initialize auth state immediately
let authInitialized = false;
let identityVersion = 0;
let identityUid: string | null = null;
let identityReady = false;

const authListeners: ((state: AuthState) => void)[] = [];

export interface IdentityChangeDetail {
  version: number;
  uid: string | null;
  previousUid: string | null;
}

/** Bumped whenever the signed-in user id changes. Late responses must ignore older versions. */
export function getIdentityVersion(): number {
  return identityVersion;
}

function publishIdentityChange(previousUid: string | null): void {
  const detail: IdentityChangeDetail = {
    version: identityVersion,
    uid: identityUid,
    previousUid
  };
  window.dispatchEvent(new CustomEvent('identity-changed', { detail }));
}

export function subscribeToAuthState(callback: (state: AuthState) => void): () => void {
  authListeners.push(callback);
  callback(authState);
  return () => {
    const index = authListeners.indexOf(callback);
    if (index > -1) authListeners.splice(index, 1);
  };
}

function notifyAuthListeners(): void {
  authListeners.forEach(listener => listener(authState));
}

function hadGuestSessions(): boolean {
  try {
    const sessions = localStorage.getItem('bld_trainer_sessions');
    if (sessions && JSON.parse(sessions).length > 0) return true;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('bld_notation_session_')) return true;
    }
  } catch {
    return false;
  }
  return false;
}

function trackSignUp(method: string): void {
  trackEvent('sign_up', {
    method,
    had_guest_sessions: hadGuestSessions(),
    ...firstTouchEventParams()
  });
}

export async function signInWithGoogle(): Promise<FirebaseUser> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const isNewUser = getAdditionalUserInfo(result)?.isNewUser === true;
    if (isNewUser) {
      trackSignUp('google');
      // Circular: attribution-claim → api-client → this module
      void import('./attribution-claim.js').then(({ claimGuestAttribution }) => claimGuestAttribution(result.user.uid));
    } else {
      void import('./attribution-claim.js').then(({ abandonPendingOnExistingSignIn }) => abandonPendingOnExistingSignIn());
      trackEvent('user_sign_in', { method: 'google' });
    }
    setUserId(result.user.uid);
    return result.user;
  } catch (error) {
    console.error('Google sign-in error:', error);
    throw error;
  }
}

export async function signUpWithEmailAndPassword(email: string, password: string): Promise<FirebaseUser> {
  try {
    const result: UserCredential = await createUserWithEmailAndPassword(auth, email, password);
    trackSignUp('email');
    setUserId(result.user.uid);
    void import('./attribution-claim.js').then(({ claimGuestAttribution }) => claimGuestAttribution(result.user.uid));
    return result.user;
  } catch (error: any) {
    console.error('Email sign-up error:', error);
    throw new Error(getFirebaseErrorMessage(error.code));
  }
}

export async function signInWithEmailAndPassword(email: string, password: string): Promise<FirebaseUser> {
  try {
    const result: UserCredential = await firebaseSignInWithEmailAndPassword(auth, email, password);
    void import('./attribution-claim.js').then(({ abandonPendingOnExistingSignIn }) => abandonPendingOnExistingSignIn());
    trackEvent('user_sign_in', {
      method: 'email'
    });
    setUserId(result.user.uid);
    return result.user;
  } catch (error: any) {
    console.error('Email sign-in error:', error);
    throw new Error(getFirebaseErrorMessage(error.code));
  }
}

export async function sendPasswordResetEmailToUser(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(auth, email);
    trackEvent('password_reset_requested', {});
  } catch (error: any) {
    console.error('Password reset error:', error);
    throw new Error(getFirebaseErrorMessage(error.code));
  }
}

function getFirebaseErrorMessage(errorCode: string): string {
  const errorMessages: Record<string, string> = {
    'auth/email-already-in-use': 'This email is already registered. Please sign in instead.',
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/operation-not-allowed': 'Email/password authentication is not enabled.',
    'auth/weak-password': 'Password should be at least 6 characters long.',
    'auth/user-disabled': 'This account has been disabled.',
    'auth/user-not-found': 'No account found with this email address.',
    'auth/wrong-password': 'Incorrect password. Please try again.',
    'auth/too-many-requests': 'Too many failed attempts. Please try again later.',
    'auth/network-request-failed': 'Network error. Please check your connection.',
  };
  
  return errorMessages[errorCode] || 'An error occurred. Please try again.';
}

export async function logOut(): Promise<void> {
  try {
    await signOut(auth);
    trackEvent('user_sign_out', {});
    setUserId(null);
    abandonGuestAttribution();
  } catch (error) {
    console.error('Sign-out error:', error);
    throw error;
  }
}

/** With expectedUid, throws instead of returning a token that belongs to someone else. */
export async function getAuthToken(expectedUid?: string): Promise<string | null> {
  const user = auth.currentUser;
  if (expectedUid !== undefined && user?.uid !== expectedUid) {
    throw new Error('The signed-in account changed');
  }
  return user ? await user.getIdToken() : null;
}

export function getCurrentUser(): FirebaseUser | null {
  return auth.currentUser;
}

export function getAuthState(): AuthState {
  return authState;
}

const OFFLINE_AUTH_WAIT_MS = 400;

function settleOfflineAuth(): void {
  if (authInitialized) return;
  const restored = auth.currentUser;
  authState = restored
    ? { user: restored, token: authState.token, isAuthenticated: true, isLoading: false }
    : { user: null, token: null, isAuthenticated: false, isLoading: false };
  authInitialized = true;
  identityReady = true;
  notifyAuthListeners();
}

function browserStorageBlocked(): boolean {
  try {
    localStorage.getItem('bld_storage_probe');
    return false;
  } catch {
    return true;
  }
}

export async function waitForAuthInit(): Promise<AuthState> {
  if (authInitialized) return authState;

  return new Promise((resolve) => {
    let settled = false;
    let unsubscribe = (): void => undefined;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      unsubscribe();
      resolve(authState);
    };
    unsubscribe = subscribeToAuthState((state) => {
      if (!state.isLoading) finish();
    });
    const shouldSettleEarly = (typeof navigator !== 'undefined' && navigator.onLine === false) || browserStorageBlocked();
    if (shouldSettleEarly) {
      window.setTimeout(() => {
        if (!authInitialized) settleOfflineAuth();
        finish();
      }, OFFLINE_AUTH_WAIT_MS);
    }
  });
}

// Initialize auth state listener
onAuthStateChanged(auth, async (user: FirebaseUser | null) => {
  console.log('Auth state changed:', user ? 'User logged in' : 'User logged out');
  const requestVersion = identityVersion;

  if (user) {
    const token = await user.getIdToken();
    // A slower token request must not restore a user who already signed out or switched.
    if (auth.currentUser?.uid !== user.uid) return;
    if (requestVersion !== identityVersion && identityUid !== user.uid) return;
    authState = {
      user,
      token,
      isAuthenticated: true,
      isLoading: false
    };
    console.log('User authenticated:', user.email);
    // Set user ID for analytics (only if not already set from signInWithGoogle)
    setUserId(user.uid);
  } else {
    if (auth.currentUser) return;
    authState = {
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false
    };
    console.log('User not authenticated');
    setUserId(null);
  }

  const nextUid = authState.user?.uid ?? null;
  const previousUid = identityUid;
  const identityChanged = !identityReady || nextUid !== identityUid;
  if (identityChanged) {
    identityVersion += 1;
    identityUid = nextUid;
  }
  const shouldPublish = identityReady && identityChanged;
  identityReady = true;
  authInitialized = true;
  notifyAuthListeners();
  if (shouldPublish) publishIdentityChange(previousUid);
});

