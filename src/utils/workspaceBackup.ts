export interface BackupDocumentItem {
  id: string;
  title: string;
  content: string;
  templateId: string;
  updatedAtMs: number;
}

export interface WorkspaceBackupPayload {
  format: 'cyver-bmzy-workspace-backup';
  version: 1;
  exportedAt: string;
  documents: BackupDocumentItem[];
}

export interface EmailAuthValidationInput {
  mode: 'login' | 'register' | 'reset';
  email: string;
  password?: string;
  displayName?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmailAuthInput(input: EmailAuthValidationInput): string | null {
  const email = input.email.trim();
  if (!email) {
    return '请输入邮箱地址。';
  }
  if (!EMAIL_PATTERN.test(email) || email.length > 160) {
    return '请输入有效的邮箱格式（例如 name@example.com）。';
  }
  if (input.mode === 'reset') {
    return null;
  }
  const password = input.password ?? '';
  if (password.length < 6) {
    return '密码长度至少为 6 位。';
  }
  if (password.length > 128) {
    return '密码长度不能超过 128 位。';
  }
  if (input.mode === 'register') {
    const name = (input.displayName ?? '').trim();
    if (name.length > 40) {
      return '昵称不能超过 40 个字符。';
    }
  }
  return null;
}

export function serializeWorkspaceBackup(documents: BackupDocumentItem[]): string {
  const safeDocs: BackupDocumentItem[] = documents.slice(0, 100).map((doc, idx) => ({
    id: String(doc.id || `doc_${idx + 1}`).slice(0, 64),
    title: (String(doc.title || '未命名文档').trim() || '未命名文档').slice(0, 120),
    content: String(doc.content || '').slice(0, 200000),
    templateId: String(doc.templateId || 'ctex-journal').slice(0, 64),
    updatedAtMs:
      typeof doc.updatedAtMs === 'number' && Number.isFinite(doc.updatedAtMs)
        ? doc.updatedAtMs
        : Date.now(),
  }));

  const payload: WorkspaceBackupPayload = {
    format: 'cyver-bmzy-workspace-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    documents: safeDocs,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseWorkspaceBackup(rawJson: string): BackupDocumentItem[] {
  if (!rawJson || rawJson.length > 10 * 1024 * 1024) {
    throw new Error('备份文件为空或超过 10MB 限制。');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('备份文件不是有效的 JSON 格式。');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('备份文件结构无效。');
  }

  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.documents) || obj.documents.length === 0) {
    throw new Error('备份文件中未找到可导入的文档。');
  }

  const seen = new Set<string>();
  const results: BackupDocumentItem[] = [];
  for (let i = 0; i < Math.min(obj.documents.length, 100); i += 1) {
    const item = obj.documents[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.content !== 'string') continue;

    let id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
        : `imported_${Date.now().toString(36)}_${i}`;
    if (!id || seen.has(id)) {
      id = `imported_${Date.now().toString(36)}_${i}`;
    }
    seen.add(id);

    const title =
      typeof rec.title === 'string' && rec.title.trim()
        ? rec.title.trim().slice(0, 120)
        : `导入文档 ${i + 1}`;
    const templateId =
      typeof rec.templateId === 'string' && rec.templateId.trim()
        ? rec.templateId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'ctex-journal'
        : 'ctex-journal';
    const updatedAtMs =
      typeof rec.updatedAtMs === 'number' && Number.isFinite(rec.updatedAtMs)
        ? rec.updatedAtMs
        : Date.now();

    results.push({
      id,
      title,
      content: rec.content.slice(0, 200000),
      templateId,
      updatedAtMs,
    });
  }

  if (results.length === 0) {
    throw new Error('备份文件中没有有效的 LaTeX 文档内容。');
  }
  return results;
}

export function formatFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return '已取消登录，您可以继续在本地免登录模式流畅使用。';
    case 'auth/popup-blocked':
      return '登录弹窗被拦截，请允许弹窗或使用邮箱登录 / 本地免登录模式。';
    case 'auth/unauthorized-domain':
      return '当前域名未在 Firebase 授权白名单中；您可以改用邮箱登录或直接免登录使用。';
    case 'auth/operation-not-allowed':
      return 'Firebase 控制台尚未开启「电子邮件/密码」登录方式，请在 Firebase Console 开启，或直接免登录本地使用。';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return '邮箱或密码不正确，请检查后重试。';
    case 'auth/email-already-in-use':
      return '该邮箱已注册，请直接切换到「登录」模式。';
    case 'auth/weak-password':
      return '密码强度不足，请设置至少 6 位密码。';
    case 'auth/invalid-email':
      return '邮箱格式不正确，请重新输入。';
    case 'auth/too-many-requests':
      return '尝试次数过多，请稍后再试。';
    case 'auth/network-request-failed':
      return '无法连接云端认证服务，请检查网络，或直接免登录本地编辑。';
    default:
      return '登录未完成，您可继续在本地免登录模式完整使用。';
  }
}
