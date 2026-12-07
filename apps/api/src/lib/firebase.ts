import admin from 'firebase-admin';
import { env } from '../config/env.js';

let initialized = false;

function ensureFirebaseApp(): admin.app.App | null {
  if (initialized && admin.apps.length > 0) {
    return admin.apps[0] ?? null;
  }

  if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
    return null;
  }

  if (admin.apps.length === 0) {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: env.FIREBASE_PROJECT_ID,
        clientEmail: env.FIREBASE_CLIENT_EMAIL,
        privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
    });
  }
  initialized = true;
  return admin.apps[0] ?? null;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  const app = ensureFirebaseApp();
  if (!app) {
    throw new Error('Firebase Admin is not configured. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY.');
  }
  const decoded = await admin.auth(app).verifyIdToken(idToken, true);
  if (!decoded.email) {
    throw new Error('Firebase account must include a verified email address.');
  }
  return {
    uid: decoded.uid,
    email: decoded.email.toLowerCase(),
    emailVerified: Boolean(decoded.email_verified),
    name: decoded.name,
  };
}

export async function sendFcmPush(params: {
  token: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}): Promise<boolean> {
  const app = ensureFirebaseApp();
  if (!app || !params.token) return false;

  try {
    await admin.messaging(app).send({
      token: params.token,
      notification: {
        title: params.title,
        body: params.body,
      },
      data: params.data,
      webpush: {
        fcmOptions: {
          link: 'https://duozen.com',
        },
      },
    });
    return true;
  } catch (err) {
    console.warn('[FCM] push delivery failed:', err instanceof Error ? err.message : err);
    return false;
  }
}
