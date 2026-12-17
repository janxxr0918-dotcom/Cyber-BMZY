import { useCallback, useEffect, useRef, useState } from 'react';
import type { PaperStyle } from '../data/themes';
import type { RemoteCommandPayload } from '../utils/preambleManager';

export interface RemoteOutlineNode {
  title: string;
  line: number;
  level: number;
  numberLabel?: string;
}

export interface RemoteDesktopSnapshot {
  docTitle: string;
  outline: RemoteOutlineNode[];
  zoom: number;
  paperStyle: PaperStyle;
  scrollSyncEnabled: boolean;
  zenMode: boolean;
  activeLine: number;
}

export interface ConnectedPhoneInfo {
  id: string;
  deviceName: string;
  connectedAt: number;
}

export interface RemoteCommandLog {
  id: string;
  fromDeviceName: string;
  command: string;
  label: string;
  timestamp: number;
}

function getRemoteWsUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/remote`;
}

export function useDesktopRemoteControl({
  code,
  snapshot,
  onExecuteCommand,
}: {
  code: string;
  snapshot: RemoteDesktopSnapshot;
  onExecuteCommand: (payload: RemoteCommandPayload, fromDeviceName: string) => void;
}) {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const snapshotRef = useRef(snapshot);
  const executeRef = useRef(onExecuteCommand);
  snapshotRef.current = snapshot;
  executeRef.current = onExecuteCommand;

  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [phones, setPhones] = useState<ConnectedPhoneInfo[]>([]);
  const [commandLogs, setCommandLogs] = useState<RemoteCommandLog[]>([]);

  useEffect(() => {
    let disposed = false;

    const connect = () => {
      if (disposed || !code) return;
      setStatus('connecting');
      const ws = new WebSocket(getRemoteWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        setStatus('connected');
        ws.send(
          JSON.stringify({
            type: 'remote:register',
            role: 'desktop',
            code,
            snapshot: snapshotRef.current,
          }),
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'remote:registered' || msg.type === 'remote:phones_update') {
            setPhones(Array.isArray(msg.phones) ? msg.phones : []);
          } else if (msg.type === 'remote:execute' && msg.payload) {
            const fromDeviceName =
              typeof msg.fromDeviceName === 'string' ? msg.fromDeviceName : '手机遥控器';
            const payload = msg.payload as RemoteCommandPayload;
            setCommandLogs((prev) => [
              {
                id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                fromDeviceName,
                command: payload.command,
                label: payload.label || payload.command,
                timestamp: typeof msg.timestamp === 'number' ? msg.timestamp : Date.now(),
              },
              ...prev.slice(0, 14),
            ]);
            executeRef.current(payload, fromDeviceName);
          }
        } catch {
          // Ignore malformed message
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setStatus('disconnected');
        if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = window.setTimeout(connect, 2400);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [code]);

  // Push live desktop snapshot updates to paired phones (debounced lightly)
  const snapshotKey = JSON.stringify({
    docTitle: snapshot.docTitle,
    zoom: snapshot.zoom,
    paperStyle: snapshot.paperStyle,
    scrollSyncEnabled: snapshot.scrollSyncEnabled,
    zenMode: snapshot.zenMode,
    activeLine: snapshot.activeLine,
    outlineLen: snapshot.outline.length,
    outlineFirst: snapshot.outline[0]?.title,
    outlineLast: snapshot.outline[snapshot.outline.length - 1]?.title,
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'remote:desktop_state',
            snapshot: snapshotRef.current,
          }),
        );
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [snapshotKey]);

  return {
    status,
    phones,
    commandLogs,
  };
}

export function usePhoneRemoteControl({
  code,
  deviceName,
}: {
  code: string;
  deviceName: string;
}) {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [desktopConnected, setDesktopConnected] = useState(false);
  const [snapshot, setSnapshot] = useState<RemoteDesktopSnapshot>({
    docTitle: '正在同步电脑端文档...',
    outline: [],
    zoom: 100,
    paperStyle: 'crisp',
    scrollSyncEnabled: true,
    zenMode: false,
    activeLine: 1,
  });
  const [lastAck, setLastAck] = useState<{
    ok: boolean;
    message: string;
    timestamp: number;
  } | null>(null);

  useEffect(() => {
    let disposed = false;

    const connect = () => {
      if (disposed || !code) return;
      setWsStatus('connecting');
      const ws = new WebSocket(getRemoteWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        setWsStatus('connected');
        ws.send(
          JSON.stringify({
            type: 'remote:register',
            role: 'phone',
            code,
            deviceName,
          }),
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'remote:state_sync') {
            setDesktopConnected(Boolean(msg.desktopConnected));
            if (msg.snapshot) {
              setSnapshot(msg.snapshot);
            }
          } else if (msg.type === 'remote:desktop_status') {
            setDesktopConnected(Boolean(msg.desktopConnected));
          } else if (msg.type === 'remote:ack') {
            setLastAck({
              ok: Boolean(msg.ok),
              message: msg.ok
                ? `已发送至电脑：${msg.label || msg.command}`
                : msg.message || '电脑端未在线',
              timestamp: Date.now(),
            });
          } else if (msg.type === 'remote:error') {
            setLastAck({
              ok: false,
              message: msg.message || '指令异常',
              timestamp: Date.now(),
            });
          }
        } catch {
          // Ignore malformed payloads
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setWsStatus('disconnected');
        if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = window.setTimeout(connect, 2200);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [code, deviceName]);

  const sendCommand = useCallback((payload: RemoteCommandPayload) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setLastAck({
        ok: false,
        message: '正在重新连接远程通道，请稍候...',
        timestamp: Date.now(),
      });
      return false;
    }
    wsRef.current.send(
      JSON.stringify({
        type: 'remote:command',
        ...payload,
      }),
    );
    return true;
  }, []);

  return {
    wsStatus,
    desktopConnected,
    snapshot,
    lastAck,
    sendCommand,
  };
}
