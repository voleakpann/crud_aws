import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics';
import {
  getAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  type Auth,
  type ConfirmationResult,
} from 'firebase/auth';                                                                                                                                                      

const firebaseConfig = {
  apiKey:
      process.env.NEXT_PUBLIC_FIREBASE_API_KEY ??
      'AIzaSyCidldwqN-Sbgd3TJ3qihKxW_L0Cw9bQmU',
  authDomain:
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ??
      'crud-test-app-8aff6.firebaseapp.com',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? 'crud-test-app-8aff6',
  storageBucket:
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ??
      'crud-test-app-8aff6.firebasestorage.app',
  messagingSenderId:
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '656266114675',
  appId:
      process.env.NEXT_PUBLIC_FIREBASE_APP_ID ??
      '1:656266114675:web:e735b6256af5450ab81c06',
  measurementId:
      process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID ?? 'G-XEPXJNS1FW',
};

// ✅ Initialize Firebase only once
export const firebaseApp: FirebaseApp = getApps().length
    ? getApp()
    : initializeApp(firebaseConfig);

// Dev-only: dump raw Identity Toolkit error responses to the console so we can
// see the actual Google error code (the Firebase SDK swallows the body).
if (typeof window !== 'undefined' && !(window as unknown as { __idtkPatched?: boolean }).__idtkPatched) {
  (window as unknown as { __idtkPatched?: boolean }).__idtkPatched = true;
  const origFetch = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    const res = await origFetch(...args);
    try {
      const url = typeof args[0] === 'string' ? args[0] : (args[0] as Request).url;
      if (url.includes('identitytoolkit.googleapis.com') && !res.ok) {
        const clone = res.clone();
        const text = await clone.text();
        console.error('[IdentityToolkit ERROR]', res.status, url, text);
      }
    } catch (_) {
      // ignore logger failures
    }
    return res;
  };

  // Async errors from inside gstatic.com/recaptcha/...recaptcha__en.js (e.g.
  // "reCAPTCHA Timeout (b)") bubble up as unhandled exceptions because they
  // are thrown outside our promise chain. Catch + swallow them so the Next.js
  // dev overlay doesn't blow up; the actual sendPhoneOtp call will still
  // reject normally and our UI will show the red error banner.
  const isRecaptchaNoise = (msg: unknown, src?: string) =>
    (typeof msg === 'string' && /reCAPTCHA/i.test(msg)) ||
    (typeof src === 'string' && src.includes('gstatic.com/recaptcha'));

  window.addEventListener(
    'error',
    (ev) => {
      if (isRecaptchaNoise(ev.message, ev.filename)) {
        console.warn('[reCAPTCHA suppressed]', ev.message, ev.filename);
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    },
    true,
  );
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason as { message?: string; stack?: string } | undefined;
    if (isRecaptchaNoise(reason?.message, reason?.stack)) {
      console.warn('[reCAPTCHA suppressed]', reason?.message);
      ev.preventDefault();
    }
  });
}

// ✅ Get Auth instance
export function firebaseAuth(): Auth {
  return getAuth(firebaseApp);
}

// ✅ Get Analytics (only in browser)
export async function getFirebaseAnalytics(): Promise<Analytics | null> {
  if (typeof window === 'undefined') return null;
  if (!(await isSupported())) return null;
  return getAnalytics(firebaseApp);
}

// ✅ Store reCAPTCHA instance globally
let recaptcha: RecaptchaVerifier | null = null;

// ✅ Clear reCAPTCHA verifier + DOM element
export function resetRecaptcha(containerId?: string): void {
  if (recaptcha) {
    try {
      recaptcha.clear();
    } catch (_) {
      // ignore errors when clearing
    }
    recaptcha = null;
  }

  // grecaptcha tracks rendered widgets on the actual DOM node, so
  // `innerHTML = ''` leaves it thinking the element is already rendered.
  // Replace the node with a fresh one (same id) so the next render is clean.
  const id = containerId ?? 'firebase-recaptcha-container';
  const el = document.getElementById(id);
  if (el && el.parentNode) {
    const fresh = document.createElement('div');
    fresh.id = id;
    el.parentNode.replaceChild(fresh, el);
  }
}

// Map Firebase auth error codes → human-readable messages.
// 400 from sendVerificationCode surfaces in the SDK as one of these codes.
function mapPhoneAuthError(code: string): string | null {
  switch (code) {
    case 'auth/invalid-phone-number':
      return 'Invalid phone number format. Expected E.164, e.g. +85512345678.';
    case 'auth/missing-phone-number':
      return 'Phone number is required.';
    case 'auth/quota-exceeded':
      return 'Daily SMS quota exceeded for this Firebase project.';
    case 'auth/too-many-requests':
      return 'Too many attempts from this device. Wait a few minutes and try again.';
    case 'auth/captcha-check-failed':
      return 'reCAPTCHA verification failed. Refresh the page and try again.';
    case 'auth/operation-not-allowed':
      return 'Phone sign-in is not enabled. Enable it in Firebase Console → Authentication → Sign-in method → Phone.';
    case 'auth/app-not-authorized':
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Firebase Auth. Add it in Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/invalid-app-credential':
      return 'reCAPTCHA / App Check token rejected. Check API key restrictions (HTTP referrers) and that Phone Auth is enabled.';
    case 'auth/network-request-failed':
      return 'Network error reaching Firebase. Check your connection.';
    case 'auth/invalid-recaptcha-token':
    case 'auth/missing-recaptcha-token':
      return 'reCAPTCHA token missing or invalid. Refresh the page and try again.';
    default:
      return null;
  }
}

// ✅ Send OTP
export async function sendPhoneOtp(
    phoneE164: string,
    recaptchaContainerId: string,
): Promise<ConfirmationResult> {
  // Fail fast on bad formats so we don't waste a Firebase round-trip.
  if (!/^\+\d{8,15}$/.test(phoneE164)) {
    throw new Error(
        `Invalid phone format: "${phoneE164}". Expected E.164 like +85512345678.`,
    );
  }

  resetRecaptcha(recaptchaContainerId);

  const container = document.getElementById(recaptchaContainerId);
  if (!container) {
    throw new Error(
        `reCAPTCHA container "#${recaptchaContainerId}" is not in the DOM.`,
    );
  }

  recaptcha = new RecaptchaVerifier(firebaseAuth(), recaptchaContainerId, {
    size: 'invisible',
    callback: () => console.log('reCAPTCHA verified'),
    'expired-callback': () => resetRecaptcha(recaptchaContainerId),
  });

  // ✅ Must render first!
  await recaptcha.render();

  try {
    return await signInWithPhoneNumber(firebaseAuth(), phoneE164, recaptcha);
  } catch (e) {
    const err = e as {
      code?: string;
      message?: string;
      customData?: { _tokenResponse?: { error?: { message?: string } } };
    };
    const code = err?.code ?? '';
    const serverMsg = err?.customData?._tokenResponse?.error?.message;
    console.error('[sendPhoneOtp] full error:', e);
    console.error('[sendPhoneOtp] code:', code, 'server message:', serverMsg);
    const friendly = mapPhoneAuthError(code);
    // Reset so a retry gets a fresh widget.
    resetRecaptcha(recaptchaContainerId);
    const detail = [friendly, code && `[${code}]`, serverMsg && `(${serverMsg})`]
      .filter(Boolean)
      .join(' ');
    throw new Error(detail || err?.message || String(e));
  }
}

// ✅ Normalize Cambodian phone number to E.164 format
export function normalizeCambodiaPhone(raw: string): string {
  const digits = raw.replace(/[\s\-()]/g, '').trim();
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('855')) return '+' + digits;
  if (digits.startsWith('0')) return '+855' + digits.substring(1);
  return '+855' + digits;
}