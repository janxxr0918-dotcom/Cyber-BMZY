import 'dotenv/config';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';
import { sanitizePairingCode, validateRemoteCommand } from './src/utils/preambleManager.ts';
import { parseReferenceIdentifier } from './src/utils/editorHelpers.ts';
import {
  buildSingleBibtex,
  parseArxivAtomXml,
  parseCrossrefWorkJson,
} from './src/utils/referenceEngine.ts';
import {
  buildDesktopLauncherFile,
  classifyReleaseAssets,
  isSafeGithubDownloadUrl,
  parseGithubRepoSlug,
  sanitizeLauncherOrigin,
  type DesktopLauncherPlatform,
} from './src/utils/desktopReleaseHelpers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// ---------------------------------------------------------------------------
// Collaborative WebSocket Room Registry (Server-Authoritative State)
// ---------------------------------------------------------------------------
interface CollabClient {
  id: string;
  name: string;
  color: string;
  line: number;
  ws: WebSocket;
}

interface CollabRoom {
  roomId: string;
  title: string;
  content: string;
  updatedAt: number;
  clients: Map<string, CollabClient>;
}

const rooms = new Map<string, CollabRoom>();

function sanitizeRoomId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

function getPresencePayload(room: CollabRoom) {
  return Array.from(room.clients.values()).map((c) => ({
    id: c.id,
    name: c.name,
    color: c.color,
    line: c.line,
  }));
}

function broadcastToRoom(room: CollabRoom, payload: object, excludeClientId?: string) {
  const serialized = JSON.stringify(payload);
  for (const [clientId, client] of room.clients.entries()) {
    if (clientId === excludeClientId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

interface RemotePhoneClient {
  id: string;
  deviceName: string;
  connectedAt: number;
  ws: WebSocket;
}

interface RemoteOutlineItem {
  title: string;
  line: number;
  level: number;
  numberLabel?: string;
}

interface RemoteDesktopSnapshot {
  docTitle: string;
  outline: RemoteOutlineItem[];
  zoom: number;
  paperStyle: 'crisp' | 'ivory' | 'night';
  scrollSyncEnabled: boolean;
  zenMode: boolean;
  activeLine: number;
}

interface RemotePairingRoom {
  code: string;
  desktop: WebSocket | null;
  snapshot: RemoteDesktopSnapshot;
  phones: Map<string, RemotePhoneClient>;
}

const remoteRooms = new Map<string, RemotePairingRoom>();

function getRemotePhonesPayload(room: RemotePairingRoom) {
  return Array.from(room.phones.values()).map((p) => ({
    id: p.id,
    deviceName: p.deviceName,
    connectedAt: p.connectedAt,
  }));
}

function sendJsonSafe(ws: WebSocket | null | undefined, payload: object) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function sanitizeDesktopSnapshot(raw: unknown, fallback: RemoteDesktopSnapshot): RemoteDesktopSnapshot {
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;
  const docTitle =
    typeof obj.docTitle === 'string' && obj.docTitle.trim()
      ? obj.docTitle.trim().slice(0, 120)
      : fallback.docTitle;
  const zoom =
    typeof obj.zoom === 'number' && Number.isFinite(obj.zoom)
      ? Math.max(70, Math.min(140, Math.round(obj.zoom)))
      : fallback.zoom;
  const paperStyle =
    obj.paperStyle === 'crisp' || obj.paperStyle === 'ivory' || obj.paperStyle === 'night'
      ? obj.paperStyle
      : fallback.paperStyle;
  const scrollSyncEnabled =
    typeof obj.scrollSyncEnabled === 'boolean' ? obj.scrollSyncEnabled : fallback.scrollSyncEnabled;
  const zenMode = typeof obj.zenMode === 'boolean' ? obj.zenMode : fallback.zenMode;
  const activeLine =
    typeof obj.activeLine === 'number' && Number.isInteger(obj.activeLine) && obj.activeLine >= 1
      ? obj.activeLine
      : fallback.activeLine;

  let outline = fallback.outline;
  if (Array.isArray(obj.outline)) {
    outline = obj.outline
      .slice(0, 80)
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        title: typeof item.title === 'string' ? item.title.slice(0, 100) : '章节',
        line: typeof item.line === 'number' && Number.isInteger(item.line) && item.line >= 1 ? item.line : 1,
        level: typeof item.level === 'number' && Number.isFinite(item.level) ? item.level : 1,
        numberLabel: typeof item.numberLabel === 'string' ? item.numberLabel.slice(0, 20) : '',
      }));
  }

  return { docTitle, outline, zoom, paperStyle, scrollSyncEnabled, zenMode, activeLine };
}

export interface StartServerOptions {
  port?: number;
  host?: string;
}

export async function startServer(options?: StartServerOptions) {
  const listenPort = options?.port ?? PORT;
  const listenHost = options?.host ?? '0.0.0.0';
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, roomsActive: rooms.size, remoteRoomsActive: remoteRooms.size });
  });

  // -------------------------------------------------------------------------
  // Desktop App Releases Lookup (Strict Allowlisted GitHub Releases API)
  // -------------------------------------------------------------------------
  app.get('/api/desktop/releases', async (req, res) => {
    try {
      const rawRepo = typeof req.query.repo === 'string' ? req.query.repo : '';
      const parsedRepo = parseGithubRepoSlug(rawRepo);
      if (!parsedRepo) {
        res.status(400).json({
          error: '请输入有效的 GitHub 仓库地址（例如 username/luminatex 或 https://github.com/username/luminatex）。',
        });
        return;
      }

      const apiUrl = `https://api.github.com/repos/${encodeURIComponent(parsedRepo.owner)}/${encodeURIComponent(parsedRepo.repo)}/releases/latest`;
      const ghResp = await fetch(apiUrl, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'LuminaTeX-Desktop-Updater/1.0',
        },
        signal: AbortSignal.timeout(8000),
      });

      if (ghResp.status === 404) {
        res.json({
          repo: parsedRepo,
          hasRelease: false,
          release: null,
          message: '该仓库尚未发布桌面安装包 Release。请先在 GitHub 仓库的 Actions 中运行一次「Build & Release Desktop App」工作流，约 5 分钟后即可直接下载。',
        });
        return;
      }

      if (!ghResp.ok) {
        res.status(502).json({
          error: `查询 GitHub Releases 失败（HTTP ${ghResp.status}），若为私有仓库请先设为公开或在 GitHub Releases 页面直接下载。`,
        });
        return;
      }

      const data = (await ghResp.json()) as Record<string, unknown>;
      const assets = classifyReleaseAssets(Array.isArray(data.assets) ? data.assets : []);
      const htmlUrl = isSafeGithubDownloadUrl(data.html_url)
        ? data.html_url
        : parsedRepo.releasesPageUrl;

      res.json({
        repo: parsedRepo,
        hasRelease: true,
        release: {
          tagName: typeof data.tag_name === 'string' ? data.tag_name : 'latest',
          name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : String(data.tag_name || '最新版本'),
          publishedAt: typeof data.published_at === 'string' ? data.published_at : '',
          htmlUrl,
          body: typeof data.body === 'string' ? data.body.slice(0, 1500) : '',
          assets,
        },
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[/api/desktop/releases] Error:', msg);
      res.status(502).json({
        error: msg.includes('Timeout') || msg.includes('aborted')
          ? '连接 GitHub 超时，请稍后重试。'
          : '暂时无法连接 GitHub 查询发布版本，请稍后再试。',
      });
    }
  });

  // -------------------------------------------------------------------------
  // Instant Native Standalone Window Launcher Download (Zero Shell Injection)
  // -------------------------------------------------------------------------
  app.get('/api/desktop/launcher', (req, res) => {
    const rawPlatform = typeof req.query.platform === 'string' ? req.query.platform.toLowerCase() : '';
    const platform: DesktopLauncherPlatform | null =
      rawPlatform === 'win' || rawPlatform === 'mac' || rawPlatform === 'linux' ? rawPlatform : null;
    if (!platform) {
      res.status(400).json({ error: '无效的平台参数，仅支持 win、mac 或 linux。' });
      return;
    }

    // Derive target origin strictly from trusted server URL or validated Host header (never raw user query)
    const protoHeader = typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : req.protocol;
    const safeProto = protoHeader === 'https' ? 'https' : 'http';
    const rawHost = typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : (req.headers.host || `localhost:${PORT}`);
    const isLocalOrDevPreviewHost =
      /^localhost(?::\d+)?$/i.test(rawHost) ||
      /^127\.0\.0\.1(?::\d+)?$/i.test(rawHost) ||
      /^ais-dev-/i.test(rawHost);
    const candidateOrigin = !isLocalOrDevPreviewHost
      ? `${safeProto}://${rawHost}`
      : (process.env.SHARED_APP_URL || process.env.APP_URL || `${safeProto}://${rawHost}`);
    const safeOrigin = sanitizeLauncherOrigin(candidateOrigin);
    if (!safeOrigin) {
      res.status(400).json({ error: '无法解析有效的应用地址。' });
      return;
    }

    const file = buildDesktopLauncherFile(platform, safeOrigin);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.content);
  });

  // -------------------------------------------------------------------------
  // Gemini AI Smart LaTeX Syntax Check & Academic Proofreading Endpoint
  // -------------------------------------------------------------------------
  app.post('/api/latex/check', async (req, res) => {
    try {
      const { source, mode } = req.body ?? {};
      if (typeof source !== 'string' || source.trim().length === 0) {
        res.status(400).json({ error: '请提供需要检测的 LaTeX 文档内容。' });
        return;
      }
      if (source.length > 60000) {
        res.status(400).json({ error: '文档长度超出单次智能检测上限（60,000 字符），请分段检测。' });
        return;
      }
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: '尚未配置 GEMINI_API_KEY，请在设置面板的 Secrets 中检查 API Key。',
        });
        return;
      }

      const numberedLines = source
        .split('\n')
        .map((line, i) => `${i + 1}: ${line}`)
        .join('\n');

      const focusInstruction =
        mode === 'polish'
          ? '除语法错误外，同时检查中英文混排规范、数学符号一致性与学术表达改进建议。'
          : '重点聚焦 LaTeX 语法错误、未闭合花括号或环境、数学公式命令拼写错误、中文标点/宏包隐患以及引用错误。';

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        system_instruction: `你是资深 LaTeX 排版与学术写作专家。请严格分析用户提供的带行号 LaTeX 源码，输出结构化 JSON 诊断报告。
${focusInstruction}
规则：
1. line 必须是准确的 1-based 行号。
2. severity 只能是 "error" | "warning" | "suggestion"。
3. category 只能是 "syntax" | "math" | "cjk" | "style"。
4. originalSnippet 必须是源码中真实存在的精确子串（用于一键替换定位），suggestedFix 是修复后的精确替换文本。如果不需要替换代码则留空字符串。
5. 若源码没有明显问题，返回空 issues 数组，并在 summary 中给予简洁肯定。
6. 所有解释使用简洁、专业、自然的中文。`,
        input: `请检查以下 LaTeX 文档（每行前为行号）：\n\n${numberedLines}`,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: {
                type: 'string',
                description: '对文档当前语法健康度与排版质量的简明总结（中文，1-2 句）。',
              },
              issues: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    line: { type: 'integer' },
                    severity: { type: 'string', enum: ['error', 'warning', 'suggestion'] },
                    category: { type: 'string', enum: ['syntax', 'math', 'cjk', 'style'] },
                    title: { type: 'string' },
                    explanation: { type: 'string' },
                    originalSnippet: { type: 'string' },
                    suggestedFix: { type: 'string' },
                  },
                  required: [
                    'id',
                    'line',
                    'severity',
                    'category',
                    'title',
                    'explanation',
                    'originalSnippet',
                    'suggestedFix',
                  ],
                },
              },
            },
            required: ['summary', 'issues'],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'AI 未返回有效诊断结果，请稍后重试。' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({
        summary: typeof parsed.summary === 'string' ? parsed.summary : '已完成智能语法检查。',
        issues: Array.isArray(parsed.issues) ? parsed.issues : [],
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[/api/latex/check] Error:', msg);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'AI 请求配额已达上限，请稍后再试或在 Settings > Secrets 中检查配额。',
        });
        return;
      }
      if (msg.includes('403') || msg.includes('401') || msg.includes('API_KEY_INVALID')) {
        res.status(403).json({
          error: 'API Key 无效或权限不足，请在 Settings > Secrets 面板检查配置。',
        });
        return;
      }
      res.status(500).json({ error: `智能语法检查服务异常：${msg}` });
    }
  });

  // -------------------------------------------------------------------------
  // Gemini AI Academic Reference Extraction Endpoint (PDF text / raw citations -> structured IEEE)
  // -------------------------------------------------------------------------
  app.post('/api/references/extract', async (req, res) => {
    try {
      const { rawText } = req.body ?? {};
      if (typeof rawText !== 'string' || rawText.trim().length === 0) {
        res.status(400).json({ error: '请提供待提取的参考文献文本或文件名列表。' });
        return;
      }
      if (rawText.length > 60000) {
        res.status(400).json({ error: '单次解析文本过长（上限 60,000 字符），请分批导入。' });
        return;
      }
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: '尚未配置 GEMINI_API_KEY，请在设置面板的 Secrets 中检查 API Key。',
        });
        return;
      }

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        system_instruction: `你是严谨的学术文献编目专家。请从用户提供的参考文献原始文本、论文 References 节或文件名中，精准提取每一条文献的结构化元数据，以便自动生成标准 IEEE / GB/T 7714 参考文献。
规则：
1. entryType 只能是 "article" | "inproceedings" | "book" | "phdthesis" | "misc"。
2. authors 必须是字符串数组，保留完整作者姓名（如 ["Zongyi Li", "Anima Anandkumar"]）。
3. key 为简洁英文 BibTeX 引用键（如 "vaswani2017attention"），确保唯一且只含字母和数字。
4. 无法确定的可选字段（volume, issue, pages, month, doi）留空字符串，不要编造不存在的 DOI 或页码。`,
        input: `请解析以下内容中的所有学术参考文献：\n\n${rawText}`,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              references: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    key: { type: 'string' },
                    entryType: {
                      type: 'string',
                      enum: ['article', 'inproceedings', 'book', 'phdthesis', 'misc'],
                    },
                    authors: { type: 'array', items: { type: 'string' } },
                    title: { type: 'string' },
                    venue: { type: 'string' },
                    volume: { type: 'string' },
                    issue: { type: 'string' },
                    pages: { type: 'string' },
                    year: { type: 'string' },
                    month: { type: 'string' },
                    doi: { type: 'string' },
                  },
                  required: ['key', 'entryType', 'authors', 'title', 'venue', 'year'],
                },
              },
            },
            required: ['references'],
          },
        },
      });

      const out = interaction.output_text?.trim();
      if (!out) {
        res.status(502).json({ error: 'AI 文献解析未返回有效结构，请重试。' });
        return;
      }
      const parsed = JSON.parse(out);
      res.json({
        references: Array.isArray(parsed.references) ? parsed.references : [],
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[/api/references/extract] Error:', msg);
      res.status(500).json({ error: `AI 文献提取服务异常：${msg}` });
    }
  });

  // -------------------------------------------------------------------------
  // Gemini Vision Math OCR Endpoint (Handwriting Canvas / Screenshot / Phone Photo -> LaTeX)
  // -------------------------------------------------------------------------
  app.post('/api/latex/ocr-math', async (req, res) => {
    try {
      const { imageBase64, mimeType, hint } = req.body ?? {};
      if (typeof imageBase64 !== 'string' || imageBase64.trim().length < 32) {
        res.status(400).json({ error: '请先手写公式或上传清晰的公式图片。' });
        return;
      }
      if (typeof mimeType !== 'string' || !ALLOWED_IMAGE_MIMES.has(mimeType)) {
        res.status(400).json({ error: '仅支持 PNG、JPEG 或 WebP 格式的公式图片。' });
        return;
      }
      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
      if (cleanBase64.length > 5_500_000 || !/^[A-Za-z0-9+/=\r\n]+$/.test(cleanBase64)) {
        res.status(400).json({ error: '图片数据格式无效或体积超过 4MB 上限。' });
        return;
      }
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: '尚未配置 GEMINI_API_KEY，请在设置面板的 Secrets 中检查 API Key。',
        });
        return;
      }

      const safeHint = typeof hint === 'string' ? hint.slice(0, 120).trim() : '';
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        system_instruction: `你是顶级的数学公式光学识别（LaTeX OCR / Detexify / Pix2Tex）专家。
请精确识别图片或手写画板中的数学符号、矩阵、方程组、积分或微积分公式，并返回可直接编译的标准 LaTeX 代码。
规则：
1. latex 字段只包含纯 LaTeX 数学表达式本身（不要包裹 $...$ 或 $$...$$，但如果本身是多行方程或矩阵可以使用 \\begin{bmatrix}...\\end{bmatrix} 或 \\begin{aligned}...\\end{aligned}）。
2. displayMode：矩阵、分式、积分、求和、多行公式设为 true；单个符号或简短变量设为 false。
3. requiredPackages：列出所需的宏包名称数组（如 ["amsmath", "amssymb", "bm"]），只含合法宏包名。
4. confidenceNote：一句简短中文说明识别结果含义或可能的歧义提示。`,
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: cleanBase64,
          },
          {
            type: 'text',
            text: safeHint
              ? `请将图片中的数学公式或符号精准转为 LaTeX 代码（补充提示：${safeHint}）。`
              : '请将图片中的数学公式或符号精准转为 LaTeX 代码。',
          },
        ],
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              latex: { type: 'string' },
              displayMode: { type: 'boolean' },
              requiredPackages: {
                type: 'array',
                items: { type: 'string' },
              },
              confidenceNote: { type: 'string' },
            },
            required: ['latex', 'displayMode', 'requiredPackages', 'confidenceNote'],
          },
        },
      });

      const out = interaction.output_text?.trim();
      if (!out) {
        res.status(502).json({ error: '公式识别未返回结果，请尝试写得更清晰后重试。' });
        return;
      }
      const parsed = JSON.parse(out);
      const latex = typeof parsed.latex === 'string' ? parsed.latex.trim() : '';
      if (!latex) {
        res.status(422).json({ error: '未能从图片中识别出有效数学公式，请重试。' });
        return;
      }
      const requiredPackages = Array.isArray(parsed.requiredPackages)
        ? parsed.requiredPackages
            .filter((p: unknown): p is string => typeof p === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(p))
            .slice(0, 6)
        : ['amsmath'];

      res.json({
        latex,
        displayMode: Boolean(parsed.displayMode),
        requiredPackages,
        confidenceNote:
          typeof parsed.confidenceNote === 'string' ? parsed.confidenceNote : '已完成数学公式识别。',
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[/api/latex/ocr-math] Error:', msg);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({ error: '识别请求过于频繁，请稍后再试。' });
        return;
      }
      res.status(500).json({ error: `公式识别服务异常：${msg}` });
    }
  });

  // -------------------------------------------------------------------------
  // Gemini AI Speech-to-LaTeX Refinement Endpoint (Spoken Math / Prose -> LaTeX)
  // -------------------------------------------------------------------------
  app.post('/api/latex/speech-to-latex', async (req, res) => {
    try {
      const { transcript, mode } = req.body ?? {};
      if (typeof transcript !== 'string' || transcript.trim().length === 0) {
        res.status(400).json({ error: '请先通过语音或文本提供需要转换的口述内容。' });
        return;
      }
      const cleanTranscript = transcript.trim();
      if (cleanTranscript.length > 4000) {
        res.status(400).json({ error: '单次语音内容过长（上限 4,000 字符），请分段转换。' });
        return;
      }
      const safeMode = mode === 'prose' || mode === 'structure' ? mode : 'math';

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: '尚未配置 GEMINI_API_KEY，请在设置面板的 Secrets 中检查 API Key。',
        });
        return;
      }

      const modeInstruction =
        safeMode === 'prose'
          ? `用户正在口述学术论文正文（可能夹杂行内数学公式、章节指令或引用意图）。
请将其润色并整理为规范的 LaTeX 学术正文段落：
1. 纠正语音识别同音错字，补全规范中英文标点，将口述中的数学变量或公式用 $...$ 包裹。
2. 如包含明确的章节标题（如"新建章节..."）请转为 \\section{...} 或 \\subsection{...}。
3. displayMode 设为 false。`
          : `用户正在用中文或英文口述数学公式、矩阵、微积分、优化问题或方程组。
请精准理解数学语义，输出可直接编译的标准 LaTeX 数学代码：
1. latex 字段只包含纯 LaTeX 数学表达式本身（不要包裹 $...$ 或 $$...$$；多行公式使用 \\begin{aligned}...\\end{aligned}，矩阵使用 \\begin{bmatrix}...\\end{bmatrix} 或 pmatrix，分段函数使用 \\begin{cases}...\\end{cases}）。
2. 自动修正语音识别中常见的数学谐音错字（如"阿尔法"->\\alpha，"偏导"->\\partial，"求和"->\\sum，"拉普拉斯"->\\nabla^2，"粗体 x"->\\bm{x}，"实数集"->\\mathbb{R}）。
3. displayMode：矩阵、积分、求和、方程组、分式、优化问题设为 true；简单变量或单符号设为 false。`;

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        system_instruction: `你是精通中英文数学表达与 LaTeX 排版的语音转写专家。
${modeInstruction}
requiredPackages：列出所需 LaTeX 宏包名数组（如 ["amsmath", "amssymb", "bm"]），只含合法宏包名。
explanation：一句简短中文说明已识别/修正的数学结构或排版要点。`,
        input: `语音转写原文：\n${cleanTranscript}`,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              latex: { type: 'string' },
              displayMode: { type: 'boolean' },
              requiredPackages: {
                type: 'array',
                items: { type: 'string' },
              },
              explanation: { type: 'string' },
            },
            required: ['latex', 'displayMode', 'requiredPackages', 'explanation'],
          },
        },
      });

      const out = interaction.output_text?.trim();
      if (!out) {
        res.status(502).json({ error: 'AI 语音精修未返回结果，请重试。' });
        return;
      }
      const parsed = JSON.parse(out);
      const latex = typeof parsed.latex === 'string' ? parsed.latex.trim() : '';
      if (!latex) {
        res.status(422).json({ error: '未能从语音内容中解析出有效 LaTeX，请重试。' });
        return;
      }
      const requiredPackages = Array.isArray(parsed.requiredPackages)
        ? parsed.requiredPackages
            .filter((p: unknown): p is string => typeof p === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(p))
            .slice(0, 6)
        : safeMode === 'math'
          ? ['amsmath']
          : [];

      res.json({
        latex,
        displayMode: Boolean(parsed.displayMode),
        requiredPackages,
        explanation:
          typeof parsed.explanation === 'string' ? parsed.explanation : '已完成 AI 语义精修。',
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[/api/latex/speech-to-latex] Error:', msg);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({ error: '语音精修请求过于频繁，请稍后再试。' });
        return;
      }
      if (msg.includes('403') || msg.includes('401') || msg.includes('API_KEY_INVALID')) {
        res.status(403).json({ error: 'API Key 无效或权限不足，请检查 Secrets 配置。' });
        return;
      }
      res.status(500).json({ error: `AI 语音转 LaTeX 服务异常：${msg}` });
    }
  });

  // -------------------------------------------------------------------------
  // DOI & arXiv One-Click Metadata + BibTeX Resolver (Strict Allowlisted APIs)
  // -------------------------------------------------------------------------
  app.post('/api/references/resolve', async (req, res) => {
    try {
      const { query } = req.body ?? {};
      if (typeof query !== 'string' || !query.trim()) {
        res.status(400).json({ error: '请输入有效的 DOI 编号/链接或 arXiv 编号/链接。' });
        return;
      }

      const parsedId = parseReferenceIdentifier(query);
      if (!parsedId) {
        res.status(400).json({
          error: '未能识别为标准 DOI（如 10.1109/... 或 https://doi.org/...）或 arXiv 编号（如 2010.08895 或 https://arxiv.org/abs/...）。',
        });
        return;
      }

      if (parsedId.kind === 'doi') {
        const endpoint = `https://api.crossref.org/works/${encodeURIComponent(parsedId.id)}`;
        const response = await fetch(endpoint, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'LuminaTeX/1.0 (Academic LaTeX Reference Resolver)',
          },
          signal: AbortSignal.timeout(9000),
        });
        if (!response.ok) {
          res.status(response.status === 404 ? 404 : 502).json({
            error:
              response.status === 404
                ? `未在 Crossref 数据库中查到 DOI「${parsedId.id}」，请核对编号是否正确。`
                : `Crossref 题录查询返回异常状态 (${response.status})，请稍后重试。`,
          });
          return;
        }
        const json = await response.json();
        const ref = parseCrossrefWorkJson(json, parsedId.id);
        if (!ref) {
          res.status(422).json({ error: 'Crossref 返回数据缺少标题等核心题录字段。' });
          return;
        }
        res.json({
          kind: 'doi',
          directUrl: parsedId.url,
          reference: ref,
          bibtex: buildSingleBibtex(ref),
        });
        return;
      }

      // arXiv Atom API lookup
      const endpoint = `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(parsedId.id)}`;
      const response = await fetch(endpoint, {
        headers: {
          Accept: 'application/atom+xml, application/xml, text/xml',
          'User-Agent': 'LuminaTeX/1.0 (Academic LaTeX Reference Resolver)',
        },
        signal: AbortSignal.timeout(9000),
      });
      if (!response.ok) {
        res.status(502).json({
          error: `arXiv 题录查询服务暂不可用 (${response.status})，请稍后重试。`,
        });
        return;
      }
      const xml = await response.text();
      const ref = parseArxivAtomXml(xml, parsedId.id);
      if (!ref) {
        res.status(404).json({
          error: `未在 arXiv 中找到编号「${parsedId.id}」，请确认编号是否正确。`,
        });
        return;
      }
      res.json({
        kind: 'arxiv',
        directUrl: parsedId.url,
        reference: ref,
        bibtex: buildSingleBibtex(ref),
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[/api/references/resolve] Error:', msg);
      res.status(502).json({
        error: msg.includes('Timeout') || msg.includes('aborted')
          ? '题录查询超时，请检查网络后重试。'
          : `解析 DOI/arXiv 失败：${msg}`,
      });
    }
  });

  // -------------------------------------------------------------------------
  // Gemini AI Real-Time LaTeX Academic Translation Endpoint (Preserves Formulas & Commands)
  // -------------------------------------------------------------------------
  app.post('/api/latex/translate', async (req, res) => {
    try {
      const { text, direction, tone } = req.body ?? {};
      if (typeof text !== 'string' || text.trim().length === 0) {
        res.status(400).json({ error: '请先在编辑器中选中文本，或输入需要翻译的段落。' });
        return;
      }
      if (text.length > 12000) {
        res.status(400).json({ error: '单次翻译上限为 12,000 字符，请分段翻译。' });
        return;
      }
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: '尚未配置 GEMINI_API_KEY，请在设置面板的 Secrets 中检查 API Key。',
        });
        return;
      }

      const safeDirection =
        direction === 'zh2en' || direction === 'en2zh' ? direction : 'auto';
      const safeTone =
        tone === 'concise' || tone === 'polish' ? tone : 'academic';

      const directionGuide =
        safeDirection === 'zh2en'
          ? '将中文精准翻译为符合顶级期刊（IEEE / Nature / NeurIPS）标准的地道学术英文。'
          : safeDirection === 'en2zh'
            ? '将英文精准翻译为流畅、严谨、符合中文核心期刊与学位论文规范的学术中文。'
            : '自动识别原文主要语言：若以中文为主则译为地道学术英文；若以英文为主则译为严谨学术中文。';

      const toneGuide =
        safeTone === 'concise'
          ? '措辞精炼克制、信息密度高，避免冗余修饰。'
          : safeTone === 'polish'
            ? '在准确翻译基础上适度润色句式与学术连接词，使表达更具发表水准。'
            : '忠实原意、术语准确、句式严谨客观。';

      const systemInstruction = `你是精通 LaTeX 排版与中英双语科研论文写作的专业学术翻译引擎。
${directionGuide}
${toneGuide}
严格遵守以下 LaTeX 保护规则：
1. 绝对保留所有数学公式（$...$、$$...$$、\\(...\\)、\\[...\\] 及 equation/align/bmatrix 等数学环境内部代码）原封不动。
2. 绝对保留所有 LaTeX 命令结构与键值（如 \\cite{...}、\\ref{...}、\\eqref{...}、\\label{...}、\\includegraphics[...]{...}、\\begin{...}、\\end{...}）。
3. 仅翻译自然语言正文，以及 \\section{}、\\subsection{}、\\caption{}、\\textbf{}、\\textit{}、\\item 等命令花括号内的可读文字。
4. 保持原文的换行与缩进结构，使译文可以直接一键替换回 LaTeX 源码并立即无错编译。`;

      const responseFormat = {
        type: 'text' as const,
        mime_type: 'application/json' as const,
        schema: {
          type: 'object',
          properties: {
            translatedText: { type: 'string' },
            detectedSourceLang: { type: 'string', enum: ['zh', 'en', 'mixed'] },
            targetLang: { type: 'string', enum: ['zh', 'en'] },
            notes: { type: 'string' },
          },
          required: ['translatedText', 'detectedSourceLang', 'targetLang', 'notes'],
        },
      };

      const runTranslateModel = (model: string) =>
        ai.interactions.create({
          model,
          store: false,
          system_instruction: systemInstruction,
          input: `请翻译以下 LaTeX 文本片段：\n\n${text}`,
          generation_config: {
            thinking_level: 'low',
          },
          response_format: responseFormat,
        });

      let interaction;
      try {
        interaction = await runTranslateModel('gemini-3.5-flash-lite');
      } catch (primaryErr: unknown) {
        const primaryMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        if (
          primaryMsg.includes('429') ||
          primaryMsg.includes('RESOURCE_EXHAUSTED') ||
          primaryMsg.includes('404') ||
          primaryMsg.includes('not found')
        ) {
          interaction = await runTranslateModel('gemini-4-hydrogen');
        } else {
          throw primaryErr;
        }
      }

      const out = interaction.output_text?.trim();
      if (!out) {
        res.status(502).json({ error: '翻译服务未返回结果，请稍后重试。' });
        return;
      }
      const parsed = JSON.parse(out);
      const translatedText =
        typeof parsed.translatedText === 'string' ? parsed.translatedText : '';
      if (!translatedText.trim()) {
        res.status(422).json({ error: '未能生成有效译文，请重试。' });
        return;
      }

      res.json({
        translatedText,
        detectedSourceLang: parsed.detectedSourceLang || 'mixed',
        targetLang: parsed.targetLang || 'en',
        notes: typeof parsed.notes === 'string' ? parsed.notes : '已完成学术翻译并保留全部 LaTeX 命令与公式。',
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[/api/latex/translate] Error:', msg);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({ error: '翻译请求过于频繁，请稍后再试。' });
        return;
      }
      if (msg.includes('403') || msg.includes('401') || msg.includes('API_KEY_INVALID')) {
        res.status(403).json({ error: 'API Key 无效或权限不足，请检查 Secrets 配置。' });
        return;
      }
      res.status(500).json({ error: `实时学术翻译服务异常：${msg}` });
    }
  });

  // -------------------------------------------------------------------------
  // Vite Middleware (Dev) or Static Dist (Production)
  // -------------------------------------------------------------------------
  const server = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {
          server,
          path: '/__vite_hmr',
        },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const localDist = path.resolve(__dirname, 'dist');
    const parentDist = path.resolve(__dirname, '..', 'dist');
    const distPath = fs.existsSync(localDist) ? localDist : parentDist;
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // -------------------------------------------------------------------------
  // WebSocket Servers (noServer + explicit upgrade router for /ws/collab & /ws/remote)
  // -------------------------------------------------------------------------
  const wss = new WebSocketServer({ noServer: true });
  const remoteWss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
    if (pathname === '/ws/collab') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (pathname === '/ws/remote') {
      remoteWss.handleUpgrade(req, socket, head, (ws) => {
        remoteWss.emit('connection', ws, req);
      });
    } else if (!isProduction && pathname === '/__vite_hmr') {
      // Handled by Vite's own HMR WebSocket listener attached to `server`
      return;
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    let activeRoomId: string | null = null;
    const clientId = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'room:join') {
          const roomId = sanitizeRoomId(msg.roomId);
          if (!roomId) {
            ws.send(JSON.stringify({ type: 'error', message: '无效的协同房间号。' }));
            return;
          }

          // Leave previous room if any
          if (activeRoomId && rooms.has(activeRoomId)) {
            const prevRoom = rooms.get(activeRoomId)!;
            prevRoom.clients.delete(clientId);
            broadcastToRoom(prevRoom, {
              type: 'presence:update',
              roomId: activeRoomId,
              clients: getPresencePayload(prevRoom),
            });
            if (prevRoom.clients.size === 0) {
              rooms.delete(activeRoomId);
            }
          }

          let room = rooms.get(roomId);
          if (!room) {
            room = {
              roomId,
              title: typeof msg.initialTitle === 'string' ? msg.initialTitle.slice(0, 120) : '协同文档',
              content: typeof msg.initialContent === 'string' ? msg.initialContent.slice(0, 200000) : '',
              updatedAt: Date.now(),
              clients: new Map(),
            };
            rooms.set(roomId, room);
          }

          const userName =
            typeof msg.userName === 'string' && msg.userName.trim()
              ? msg.userName.trim().slice(0, 32)
              : `协作者 ${room.clients.size + 1}`;
          const color =
            typeof msg.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(msg.color)
              ? msg.color
              : '#3b82f6';

          room.clients.set(clientId, {
            id: clientId,
            name: userName,
            color,
            line: 1,
            ws,
          });
          activeRoomId = roomId;

          ws.send(
            JSON.stringify({
              type: 'room:state',
              roomId,
              clientId,
              title: room.title,
              content: room.content,
              updatedAt: room.updatedAt,
              clients: getPresencePayload(room),
            }),
          );

          broadcastToRoom(
            room,
            {
              type: 'presence:update',
              roomId,
              clients: getPresencePayload(room),
            },
            clientId,
          );
          return;
        }

        if (msg.type === 'doc:update' && activeRoomId) {
          const room = rooms.get(activeRoomId);
          if (!room) return;
          if (typeof msg.content === 'string' && msg.content.length <= 200000) {
            room.content = msg.content;
          }
          if (typeof msg.title === 'string' && msg.title.trim().length > 0) {
            room.title = msg.title.slice(0, 120);
          }
          room.updatedAt = Date.now();

          const client = room.clients.get(clientId);
          if (client && typeof msg.cursorLine === 'number' && Number.isFinite(msg.cursorLine)) {
            client.line = Math.max(1, Math.floor(msg.cursorLine));
          }

          broadcastToRoom(
            room,
            {
              type: 'doc:sync',
              roomId: activeRoomId,
              senderId: clientId,
              title: room.title,
              content: room.content,
              updatedAt: room.updatedAt,
              clients: getPresencePayload(room),
            },
            clientId,
          );
          return;
        }

        if (msg.type === 'cursor:update' && activeRoomId) {
          const room = rooms.get(activeRoomId);
          if (!room) return;
          const client = room.clients.get(clientId);
          if (client && typeof msg.line === 'number' && Number.isFinite(msg.line)) {
            client.line = Math.max(1, Math.floor(msg.line));
            broadcastToRoom(
              room,
              {
                type: 'presence:update',
                roomId: activeRoomId,
                clients: getPresencePayload(room),
              },
              clientId,
            );
          }
          return;
        }

        if (msg.type === 'room:leave' && activeRoomId) {
          const room = rooms.get(activeRoomId);
          if (room) {
            room.clients.delete(clientId);
            broadcastToRoom(room, {
              type: 'presence:update',
              roomId: activeRoomId,
              clients: getPresencePayload(room),
            });
            if (room.clients.size === 0) {
              rooms.delete(activeRoomId);
            }
          }
          activeRoomId = null;
        }
      } catch (err) {
        console.error('[ws/collab] Failed to process message:', err);
      }
    });

    ws.on('close', () => {
      if (activeRoomId && rooms.has(activeRoomId)) {
        const room = rooms.get(activeRoomId)!;
        room.clients.delete(clientId);
        broadcastToRoom(room, {
          type: 'presence:update',
          roomId: activeRoomId,
          clients: getPresencePayload(room),
        });
        if (room.clients.size === 0) {
          rooms.delete(activeRoomId);
        }
      }
    });
  });

  // -------------------------------------------------------------------------
  // Phone-to-Desktop Remote Control WebSocket Bridge (/ws/remote)
  // -------------------------------------------------------------------------
  remoteWss.on('connection', (ws) => {
    let boundCode: string | null = null;
    let boundRole: 'desktop' | 'phone' | null = null;
    const phoneId = `ph_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    const cleanupConnection = () => {
      if (!boundCode) return;
      const room = remoteRooms.get(boundCode);
      if (!room) return;

      if (boundRole === 'desktop' && room.desktop === ws) {
        room.desktop = null;
        for (const phone of room.phones.values()) {
          sendJsonSafe(phone.ws, {
            type: 'remote:desktop_status',
            code: boundCode,
            desktopConnected: false,
          });
        }
      } else if (boundRole === 'phone') {
        room.phones.delete(phoneId);
        sendJsonSafe(room.desktop, {
          type: 'remote:phones_update',
          code: boundCode,
          phones: getRemotePhonesPayload(room),
        });
      }

      if (!room.desktop && room.phones.size === 0) {
        remoteRooms.delete(boundCode);
      }
      boundCode = null;
      boundRole = null;
    };

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'remote:register') {
          const code = sanitizePairingCode(typeof msg.code === 'string' ? msg.code : '');
          const role = msg.role === 'desktop' || msg.role === 'phone' ? msg.role : null;
          if (code.length < 4 || !role) {
            sendJsonSafe(ws, { type: 'remote:error', message: '无效的配对码或设备角色。' });
            return;
          }

          cleanupConnection();

          let room = remoteRooms.get(code);
          if (!room) {
            room = {
              code,
              desktop: null,
              snapshot: {
                docTitle: 'LuminaTeX 文档',
                outline: [],
                zoom: 100,
                paperStyle: 'crisp',
                scrollSyncEnabled: true,
                zenMode: false,
                activeLine: 1,
              },
              phones: new Map(),
            };
            remoteRooms.set(code, room);
          }

          boundCode = code;
          boundRole = role;

          if (role === 'desktop') {
            room.desktop = ws;
            room.snapshot = sanitizeDesktopSnapshot(msg.snapshot, room.snapshot);
            sendJsonSafe(ws, {
              type: 'remote:registered',
              role: 'desktop',
              code,
              phones: getRemotePhonesPayload(room),
            });
            for (const phone of room.phones.values()) {
              sendJsonSafe(phone.ws, {
                type: 'remote:state_sync',
                code,
                desktopConnected: true,
                snapshot: room.snapshot,
              });
            }
          } else {
            const deviceName =
              typeof msg.deviceName === 'string' && msg.deviceName.trim()
                ? msg.deviceName.trim().slice(0, 32)
                : `移动遥控器 ${room.phones.size + 1}`;
            room.phones.set(phoneId, {
              id: phoneId,
              deviceName,
              connectedAt: Date.now(),
              ws,
            });
            sendJsonSafe(ws, {
              type: 'remote:state_sync',
              code,
              phoneId,
              desktopConnected: Boolean(room.desktop && room.desktop.readyState === WebSocket.OPEN),
              snapshot: room.snapshot,
            });
            sendJsonSafe(room.desktop, {
              type: 'remote:phones_update',
              code,
              phones: getRemotePhonesPayload(room),
            });
          }
          return;
        }

        if (msg.type === 'remote:desktop_state' && boundCode && boundRole === 'desktop') {
          const room = remoteRooms.get(boundCode);
          if (!room) return;
          room.snapshot = sanitizeDesktopSnapshot(msg.snapshot, room.snapshot);
          for (const phone of room.phones.values()) {
            sendJsonSafe(phone.ws, {
              type: 'remote:state_sync',
              code: boundCode,
              desktopConnected: true,
              snapshot: room.snapshot,
            });
          }
          return;
        }

        if (msg.type === 'remote:command' && boundCode && boundRole === 'phone') {
          const room = remoteRooms.get(boundCode);
          if (!room) return;
          const validated = validateRemoteCommand(msg);
          if (!validated) {
            sendJsonSafe(ws, { type: 'remote:error', message: '不被允许的远程控制指令。' });
            return;
          }
          if (!room.desktop || room.desktop.readyState !== WebSocket.OPEN) {
            sendJsonSafe(ws, {
              type: 'remote:ack',
              ok: false,
              command: validated.command,
              message: '电脑端当前未在线，请保持电脑编辑器页面开启。',
            });
            return;
          }

          const phoneMeta = room.phones.get(phoneId);
          sendJsonSafe(room.desktop, {
            type: 'remote:execute',
            code: boundCode,
            fromPhoneId: phoneId,
            fromDeviceName: phoneMeta?.deviceName || '手机遥控器',
            timestamp: Date.now(),
            payload: validated,
          });
          sendJsonSafe(ws, {
            type: 'remote:ack',
            ok: true,
            command: validated.command,
            label: validated.label || validated.command,
            timestamp: Date.now(),
          });
        }
      } catch (err) {
        console.error('[ws/remote] Failed to process message:', err);
      }
    });

    ws.on('close', cleanupConnection);
  });

  const boundPort = await new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(listenPort, listenHost, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : listenPort;
      console.log(`LuminaTeX server running on http://${listenHost === '0.0.0.0' ? 'localhost' : listenHost}:${actualPort}`);
      resolve(actualPort);
    });
  });

  return {
    port: boundPort,
    close: () => {
      wss.close();
      remoteWss.close();
      server.close();
    },
  };
}

// Only auto-start when executed directly (e.g. `tsx server.ts` or `node server.ts`),
// so Electron main process can import and call `startServer({ host: '127.0.0.1', port: 0 })`.
const invokedDirectly =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (invokedDirectly) {
  startServer().catch((err) => {
    console.error('Failed to start LuminaTeX server:', err);
    process.exit(1);
  });
}
