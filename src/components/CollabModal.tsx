import React, { useState } from 'react';
import { X, Users, Copy, Check, Link2, LogOut } from 'lucide-react';
import { generateRoomCode, type CollaboratorPeer } from '../hooks/useCollaboration';

interface CollabModalProps {
  open: boolean;
  onClose: () => void;
  roomId: string | null;
  status: 'idle' | 'connecting' | 'connected' | 'error';
  peers: CollaboratorPeer[];
  clientId: string | null;
  errorMessage: string | null;
  onStartRoom: (code: string) => void;
  onLeaveRoom: () => void;
}

export function CollabModal({
  open,
  onClose,
  roomId,
  status,
  peers,
  clientId,
  errorMessage,
  onStartRoom,
  onLeaveRoom,
}: CollabModalProps) {
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const shareUrl = roomId
    ? `${window.location.origin}${window.location.pathname}?room=${roomId}`
    : '';

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback copy unavailable in restricted sandbox
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleaned) return;
    onStartRoom(cleaned);
    setJoinCode('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="多端实时协同编辑"
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b101d] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/8">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              多端实时协同编辑
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              通过房间号或链接在电脑、平板或团队成员之间实时同步编辑
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭协同窗口"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {errorMessage && (
            <div
              role="alert"
              className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
            >
              {errorMessage}
            </div>
          )}

          {roomId && status === 'connected' ? (
            <div className="space-y-4">
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                <div className="text-xs text-slate-500 dark:text-slate-400">当前协同房间号</div>
                <div className="mt-1 flex items-center justify-between gap-3">
                  <span
                    data-testid="active-room-code"
                    className="text-xl font-mono font-bold tracking-widest text-slate-900 dark:text-slate-100 tabular-nums"
                  >
                    {roomId}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? '已复制链接' : '复制邀请链接'}</span>
                  </button>
                </div>
                <div className="mt-2 text-[11px] font-mono text-slate-400 truncate">{shareUrl}</div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    <span>在线协作者 ({peers.length})</span>
                  </span>
                  <span className="text-[11px] font-normal text-emerald-600 dark:text-emerald-400">
                    实时通道已连接
                  </span>
                </div>
                <ul className="divide-y divide-slate-200/70 dark:divide-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {peers.map((peer) => (
                    <li key={peer.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: peer.color }}
                        />
                        <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {peer.name}
                          {peer.id === clientId ? '（本机）' : ''}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-slate-400 shrink-0">
                        第 {peer.line} 行
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={onLeaveRoom}
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 rounded-lg border border-red-200 dark:border-red-900/60 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>断开当前协同房间</span>
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <button
                  type="button"
                  disabled={status === 'connecting'}
                  onClick={() => onStartRoom(generateRoomCode())}
                  className="w-full py-2.5 px-4 rounded-lg text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60 cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {status === 'connecting' ? '正在建立协同房间...' : '基于当前文档创建协同房间'}
                </button>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  创建后将生成专属 6 位房间号，支持在手机、平板或协作者浏览器中打开同一文档同步修改。
                </p>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <form onSubmit={handleJoinSubmit} className="space-y-2.5">
                  <label
                    htmlFor="collab-room-input"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    加入已有协同房间
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="collab-room-input"
                        type="text"
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        placeholder="输入 6 位房间号（例如 A7K9M2）"
                        maxLength={12}
                        className="w-full pl-8 pr-3 py-2 text-xs font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!joinCode.trim() || status === 'connecting'}
                      className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      加入房间
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
