import { useCallback, useEffect, useRef, useState } from 'react';

export interface CollaboratorPeer {
  id: string;
  name: string;
  color: string;
  line: number;
}

interface UseCollaborationOptions {
  userName: string;
  onRemoteSync: (payload: { title: string; content: string }) => void;
}

const PEER_COLORS = ['#0D9488', '#2F54EB', '#C26D1F', '#BE343E', '#6D28D9', '#0284C7'];

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function useCollaboration({ userName, onRemoteSync }: UseCollaborationOptions) {
  const [roomId, setRoomId] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [clientId, setClientId] = useState<string | null>(null);
  const [peers, setPeers] = useState<CollaboratorPeer[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const onRemoteSyncRef = useRef(onRemoteSync);
  const myColorRef = useRef(PEER_COLORS[Math.floor(Math.random() * PEER_COLORS.length)]);
  const reconnectTimerRef = useRef<number | null>(null);
  const pendingRoomRef = useRef<{ roomId: string; title: string; content: string } | null>(null);

  useEffect(() => {
    onRemoteSyncRef.current = onRemoteSync;
  }, [onRemoteSync]);

  const disconnect = useCallback(() => {
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    pendingRoomRef.current = null;
    const ws = wsRef.current;
    if (ws) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'room:leave' }));
      }
      ws.onclose = null;
      ws.close();
      wsRef.current = null;
    }
    setRoomId(null);
    setClientId(null);
    setPeers([]);
    setStatus('idle');
    setErrorMessage(null);
  }, []);

  const joinRoom = useCallback(
    (targetRoomId: string, initialTitle: string, initialContent: string) => {
      const cleanId = targetRoomId.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
      if (!cleanId) {
        setErrorMessage('请输入有效的房间号（字母或数字）。');
        return;
      }

      disconnect();
      setStatus('connecting');
      setErrorMessage(null);
      pendingRoomRef.current = { roomId: cleanId, title: initialTitle, content: initialContent };

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/collab`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomId: cleanId,
            userName: userName || '协作者',
            color: myColorRef.current,
            initialTitle,
            initialContent,
          }),
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'room:state') {
            setRoomId(msg.roomId);
            setClientId(msg.clientId);
            setPeers(Array.isArray(msg.clients) ? msg.clients : []);
            setStatus('connected');
            if (typeof msg.content === 'string' && msg.content.length > 0) {
              onRemoteSyncRef.current({
                title: typeof msg.title === 'string' ? msg.title : initialTitle,
                content: msg.content,
              });
            }
          } else if (msg.type === 'doc:sync') {
            if (Array.isArray(msg.clients)) {
              setPeers(msg.clients);
            }
            onRemoteSyncRef.current({
              title: typeof msg.title === 'string' ? msg.title : initialTitle,
              content: typeof msg.content === 'string' ? msg.content : '',
            });
          } else if (msg.type === 'presence:update') {
            if (Array.isArray(msg.clients)) {
              setPeers(msg.clients);
            }
          } else if (msg.type === 'error') {
            setErrorMessage(msg.message || '协同房间连接出错');
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        setStatus('error');
        setErrorMessage('实时协同通道连接失败，请稍后重试。');
      };

      ws.onclose = () => {
        if (pendingRoomRef.current) {
          setStatus('connecting');
          reconnectTimerRef.current = window.setTimeout(() => {
            const p = pendingRoomRef.current;
            if (p) joinRoom(p.roomId, p.title, p.content);
          }, 2500);
        }
      };
    },
    [disconnect, userName],
  );

  const broadcastEdit = useCallback((title: string, content: string, cursorLine: number) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'doc:update',
          title,
          content,
          cursorLine,
        }),
      );
    }
  }, []);

  const broadcastCursor = useCallback((line: number) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'cursor:update', line }));
    }
  }, []);

  useEffect(() => {
    return () => {
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, []);

  return {
    roomId,
    status,
    clientId,
    peers,
    errorMessage,
    joinRoom,
    leaveRoom: disconnect,
    broadcastEdit,
    broadcastCursor,
  };
}
