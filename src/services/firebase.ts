import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { WorkspaceSkin } from '../data/themes';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate connection to Firestore on initial boot
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export interface CloudLatexDoc {
  id: string;
  title: string;
  content: string;
  templateId: string;
  ownerId: string;
  ownerName: string;
  isShared: boolean;
  shareCode: string;
  updatedAtMs: number;
}

function sanitizeId(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return clean || `doc_${Date.now().toString(36)}`;
}

function sanitizeShareCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
}

export async function signInWithGoogle(): Promise<User> {
  const desktopBridge =
    typeof window !== 'undefined' ? window.luminaDesktop : undefined;
  if (desktopBridge?.isElectron && typeof desktopBridge.signInWithGoogle === 'function') {
    const tokens = await desktopBridge.signInWithGoogle();
    if (tokens?.error) {
      const err = new Error(tokens.error) as Error & { code?: string };
      err.code = tokens.error;
      throw err;
    }
    if (!tokens?.idToken && !tokens?.accessToken) {
      const err = new Error('Google 登录未返回有效凭据，请重试。') as Error & { code?: string };
      err.code = 'auth/internal-error';
      throw err;
    }
    const credential = GoogleAuthProvider.credential(
      tokens.idToken || null,
      tokens.accessToken || null,
    );
    const cred = await signInWithCredential(auth, credential);
    return cred.user;
  }

  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function registerWithEmail(
  email: string,
  password: string,
  displayName?: string,
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const safeName = (displayName || '').trim().slice(0, 40);
  if (safeName) {
    await updateProfile(cred.user, { displayName: safeName }).catch(() => {});
  }
  await sendEmailVerification(cred.user).catch(() => {});
  return cred.user;
}

export async function resetPasswordWithEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('请先登录后再发送验证邮件。');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export function subscribeUserDocuments(
  uid: string,
  onDocs: (docs: CloudLatexDoc[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const path = 'documents';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: CloudLatexDoc[] = snapshot.docs.map((snap) => {
        const d = snap.data();
        const ts = d.updatedAt as Timestamp | undefined;
        return {
          id: snap.id,
          title: typeof d.title === 'string' ? d.title : '未命名文档',
          content: typeof d.content === 'string' ? d.content : '',
          templateId: typeof d.templateId === 'string' ? d.templateId : 'ctex-journal',
          ownerId: typeof d.ownerId === 'string' ? d.ownerId : uid,
          ownerName: typeof d.ownerName === 'string' ? d.ownerName : '作者',
          isShared: Boolean(d.isShared),
          shareCode: typeof d.shareCode === 'string' ? d.shareCode : '',
          updatedAtMs: ts && typeof ts.toMillis === 'function' ? ts.toMillis() : Date.now(),
        };
      });
      list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onDocs(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    },
  );
}

export async function saveCloudDocument(params: {
  id: string;
  title: string;
  content: string;
  templateId: string;
  isNew: boolean;
  isShared?: boolean;
  shareCode?: string;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('请先登录以同步文档到云端。');

  const docId = sanitizeId(params.id);
  const docPath = `documents/${docId}`;
  const docRef = doc(db, 'documents', docId);

  const safeTitle = (params.title.trim() || '未命名文档').slice(0, 120);
  const safeContent = params.content.slice(0, 200000);
  const safeTemplateId = sanitizeId(params.templateId || 'ctex-journal');

  try {
    if (params.isNew) {
      await setDoc(docRef, {
        title: safeTitle,
        content: safeContent,
        templateId: safeTemplateId,
        ownerId: user.uid,
        ownerName: (user.displayName || '学者').slice(0, 80),
        isShared: Boolean(params.isShared),
        shareCode: sanitizeShareCode(params.shareCode || ''),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, {
        title: safeTitle,
        content: safeContent,
        templateId: safeTemplateId,
        updatedAt: serverTimestamp(),
      });
    }
    return docId;
  } catch (error) {
    handleFirestoreError(error, params.isNew ? OperationType.CREATE : OperationType.UPDATE, docPath);
  }
}

export async function deleteCloudDocument(docId: string): Promise<void> {
  const safeId = sanitizeId(docId);
  const docPath = `documents/${safeId}`;
  try {
    await deleteDoc(doc(db, 'documents', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function loadUserThemePrefs(uid: string): Promise<Partial<WorkspaceSkin> | null> {
  const safeUid = sanitizeId(uid);
  const docPath = `userPrefs/${safeUid}`;
  try {
    const snap = await getDoc(doc(db, 'userPrefs', safeUid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      mode: d.mode === 'dark' ? 'dark' : 'light',
      accent: typeof d.accent === 'string' ? d.accent : 'celadon',
      wallpaperId: typeof d.wallpaperId === 'string' ? d.wallpaperId : 'ink-mist',
      customWallpaperUrl: typeof d.customWallpaperUrl === 'string' ? d.customWallpaperUrl : '',
      glassOpacity: typeof d.glassOpacity === 'number' ? d.glassOpacity : 0.86,
      glassBlur: typeof d.glassBlur === 'number' ? d.glassBlur : 14,
      fluidMotion: d.fluidMotion === 'off' || d.fluidMotion === 'lively' ? d.fluidMotion : 'gentle',
      paperStyle: d.paperStyle === 'ivory' || d.paperStyle === 'night' ? d.paperStyle : 'crisp',
      fontSize: typeof d.fontSize === 'number' ? d.fontSize : 14,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function saveUserThemePrefs(uid: string, skin: WorkspaceSkin): Promise<void> {
  const safeUid = sanitizeId(uid);
  const docPath = `userPrefs/${safeUid}`;
  const ref = doc(db, 'userPrefs', safeUid);
  const payload = {
    userId: safeUid,
    mode: skin.mode === 'dark' ? 'dark' : 'light',
    accent: sanitizeId(skin.accent || 'celadon').slice(0, 32),
    wallpaperId: sanitizeId(skin.wallpaperId || 'ink-mist').slice(0, 64),
    customWallpaperUrl: (skin.customWallpaperUrl || '').slice(0, 1000),
    glassOpacity: Math.min(1, Math.max(0.5, Number(skin.glassOpacity) || 0.86)),
    glassBlur: Math.min(32, Math.max(0, Number(skin.glassBlur) || 14)),
    fluidMotion: skin.fluidMotion === 'off' || skin.fluidMotion === 'lively' ? skin.fluidMotion : 'gentle',
    paperStyle: skin.paperStyle === 'ivory' || skin.paperStyle === 'night' ? skin.paperStyle : 'crisp',
    fontSize: Math.min(22, Math.max(12, Number(skin.fontSize) || 14)),
    updatedAt: serverTimestamp(),
  };

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const { userId: _ignored, ...updateFields } = payload;
      await updateDoc(ref, updateFields);
    } else {
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}
