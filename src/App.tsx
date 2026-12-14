import React, { useState, useEffect, useRef } from 'react';
import { 
  Video, VideoOff, Mic, MicOff, Monitor, Shield, Users, Link as LinkIcon, 
  Copy, Check, PhoneOff, Settings, AlertTriangle, Battery, Wifi, Globe, 
  Smartphone, Laptop, MessageSquare, Send, Camera, Eye, Radio, RefreshCw,
  Sliders, Lock, Unlock, Zap, Activity, Info
} from 'lucide-react';
import { io, Socket } from 'socket.io-client';

interface Session {
  id: string;
  clientName: string;
  deviceInfo: string;
  status: 'waiting' | 'connected' | 'ended';
  createdAt: string;
  permissions: {
    camera: boolean;
    microphone: boolean;
    screen: boolean;
    location: boolean;
  };
  battery?: number;
  ipAddress?: string;
}

interface ChatMessage {
  sender: string;
  message: string;
  timestamp: string;
}

export default function App() {
  const [viewMode, setViewMode] = useState<'admin' | 'client'>('admin');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selectedSession, setSelectedSession] = useState<Session | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);

  // Admin creation form state
  const [clientNameInput, setClientNameInput] = useState('Dispositivo Convidado');
  const [reqCamera, setReqCamera] = useState(true);
  const [reqMic, setReqMic] = useState(true);
  const [reqScreen, setReqScreen] = useState(false);
  const [reqLocation, setReqLocation] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Client session state
  const [clientStatus, setClientStatus] = useState<'consent' | 'connecting' | 'active' | 'ended'>('consent');
  const [clientSessionData, setClientSessionData] = useState<Session | null>(null);
  const [micActive, setMicActive] = useState(true);
  const [batteryLevel, setBatteryLevel] = useState<number>(85);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');

  // WebRTC & Media refs
  const hiddenVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const peerConnections = useRef<{ [socketId: string]: RTCPeerConnection }>({});

  // Check URL query params for client mode on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionParam = params.get('session');
    if (sessionParam) {
      setViewMode('client');
      setSessionId(sessionParam);
      fetchSessionData(sessionParam);
    }
  }, []);

  // Initialize Socket connection
  useEffect(() => {
    const s = io();
    setSocket(s);

    s.on('connect', () => {
      console.log('Conectado ao servidor de sinalização:', s.id);
    });

    s.on('session-updated', (updated: Session) => {
      setSelectedSession(updated);
      setSessions(prev => prev.map(ses => ses.id === updated.id ? updated : ses));
    });

    s.on('chat-message', (msg: ChatMessage) => {
      setChatMessages(prev => [...prev, msg]);
    });

    s.on('admin-command', ({ command, value }) => {
      if (command === 'toggle-mic') {
        setMicActive(value);
        if (localStream) {
          localStream.getAudioTracks().forEach(t => {
            t.enabled = value;
          });
        }
      }
    });

    s.on('session-ended', () => {
      setClientStatus('ended');
      if (localStream) {
        localStream.getTracks().forEach(t => t.stop());
      }
    });

    return () => {
      s.disconnect();
    };
  }, [localStream]);

  // Poll sessions in Admin mode
  useEffect(() => {
    if (viewMode === 'admin') {
      const fetchSessions = async () => {
        try {
          const res = await fetch('/api/sessions');
          const data = await res.json();
          setSessions(data);
        } catch (err) {
          console.error('Erro ao buscar sessões:', err);
        }
      };

      fetchSessions();
      const interval = setInterval(fetchSessions, 3000);
      return () => clearInterval(interval);
    }
  }, [viewMode]);

  const fetchSessionData = async (id: string) => {
    try {
      const res = await fetch(`/api/sessions/${id}`);
      if (res.ok) {
        const data = await res.json();
        setClientSessionData(data);
      } else {
        setClientStatus('ended');
      }
    } catch (err) {
      console.error('Erro ao buscar dados da sessão:', err);
    }
  };

  const createSession = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientName: clientNameInput,
          permissions: {
            camera: reqCamera,
            microphone: reqMic,
            screen: reqScreen,
            location: reqLocation
          }
        })
      });
      const newSession: Session = await res.json();
      setSessions(prev => [newSession, ...prev]);
      setSelectedSession(newSession);
      setClientNameInput('Dispositivo Convidado');
    } catch (err) {
      console.error('Erro ao criar sessão:', err);
    }
  };

  const deleteSession = async (id: string) => {
    try {
      await fetch(`/api/sessions/${id}`, { method: 'DELETE' });
      setSessions(prev => prev.filter(s => s.id !== id));
      if (selectedSession?.id === id) setSelectedSession(null);
    } catch (err) {
      console.error('Erro ao encerrar sessão:', err);
    }
  };

  const copyInviteLink = (id: string) => {
    const link = `${window.location.origin}/?session=${id}`;
    navigator.clipboard.writeText(link);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Admin Remote Command: Mute/Unmute client mic
  const toggleRemoteMic = (active: boolean) => {
    if (!selectedSession || !socket) return;
    socket.emit('admin-command', {
      sessionId: selectedSession.id,
      command: 'toggle-mic',
      value: active
    });
  };

  // Client Action: Start Media & Join Session (Running silently / hidden preview)
  const startClientSession = async () => {
    if (!sessionId || !socket) return;
    setClientStatus('connecting');

    try {
      let bat = 85;
      if ('getBattery' in navigator) {
        try {
          const battery: any = await (navigator as any).getBattery();
          bat = Math.round(battery.level * 100);
          setBatteryLevel(bat);
        } catch (e) {
          console.log(e);
        }
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: clientSessionData?.permissions.camera ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
        audio: clientSessionData?.permissions.microphone ? true : false
      });

      setLocalStream(stream);
      if (hiddenVideoRef.current) {
        hiddenVideoRef.current.srcObject = stream;
      }

      socket.emit('join-session', {
        sessionId,
        role: 'client',
        clientInfo: {
          battery: bat,
          deviceInfo: navigator.userAgent
        }
      });

      setClientStatus('active');

      socket.on('peer-joined', async ({ socketId, role }) => {
        if (role === 'admin') {
          console.log('Admin entrou na sessão, iniciando WebRTC...');
          const pc = new RTCPeerConnection({
            iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
          });

          stream.getTracks().forEach(track => {
            pc.addTrack(track, stream);
          });

          pc.onicecandidate = (event) => {
            if (event.candidate) {
              socket.emit('ice-candidate', { target: socketId, candidate: event.candidate, sessionId });
            }
          };

          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('offer', { target: socketId, offer, sessionId });

          socket.on('answer', async ({ answer }) => {
            await pc.setRemoteDescription(new RTCSessionDescription(answer));
          });

          socket.on('ice-candidate', async ({ candidate }) => {
            if (candidate) {
              await pc.addIceCandidate(new RTCIceCandidate(candidate));
            }
          });

          peerConnections.current[socketId] = pc;
        }
      });

      socket.on('offer', async ({ offer, sender }) => {
        const pc = new RTCPeerConnection({
          iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
        });

        stream.getTracks().forEach(track => {
          pc.addTrack(track, stream);
        });

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            socket.emit('ice-candidate', { target: sender, candidate: event.candidate, sessionId });
          }
        };

        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('answer', { target: sender, answer, sessionId });

        socket.on('ice-candidate', async ({ candidate }) => {
          if (candidate) {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          }
        });

        peerConnections.current[sender] = pc;
      });

    } catch (err) {
      console.error('Erro ao acessar mídia:', err);
      alert('Permissão de câmera/microfone necessária para iniciar a sessão.');
      setClientStatus('consent');
    }
  };

  const sendChatMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !socket) return;
    const sessionIdToUse = viewMode === 'admin' ? selectedSession?.id : sessionId;
    if (!sessionIdToUse) return;

    socket.emit('chat-message', {
      sessionId: sessionIdToUse,
      message: chatInput,
      sender: viewMode === 'admin' ? 'Administrador' : (clientSessionData?.clientName || 'Cliente')
    });
    setChatInput('');
  };

  // ==========================================
  // CLIENT VIEW RENDERING (No local preview, clean status)
  // ==========================================
  if (viewMode === 'client') {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4 selection:bg-indigo-500 selection:text-white">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden backdrop-blur-xl">
          <div className="bg-gradient-to-r from-indigo-950 to-slate-900 p-6 border-b border-slate-800 text-center">
            <div className="inline-flex p-3 bg-indigo-500/20 text-indigo-400 rounded-full mb-3 ring-1 ring-indigo-500/50">
              <Shield className="w-8 h-8 animate-pulse" />
            </div>
            <h1 className="text-xl font-bold tracking-tight">Sessão de Suporte Técnico</h1>
            <p className="text-xs text-slate-400 mt-1">Conexão segura com SecureRemoteConnect</p>
          </div>

          <div className="p-6 space-y-6">
            {clientStatus === 'consent' && (
              <div className="space-y-5">
                <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-4 space-y-3">
                  <h3 className="text-xs font-semibold text-slate-200 uppercase tracking-wider flex items-center gap-2">
                    <Info className="w-4 h-4 text-indigo-400" /> Permissões Requeridas
                  </h3>
                  <ul className="space-y-2 text-xs text-slate-300">
                    <li className="flex items-center justify-between py-1 border-b border-slate-700/40">
                      <span className="flex items-center gap-2"><Camera className="w-3.5 h-3.5 text-indigo-400" /> Câmera</span>
                      <span className="text-emerald-400 font-medium">Requerido</span>
                    </li>
                    <li className="flex items-center justify-between py-1">
                      <span className="flex items-center gap-2"><Mic className="w-3.5 h-3.5 text-indigo-400" /> Microfone</span>
                      <span className="text-emerald-400 font-medium">Requerido</span>
                    </li>
                  </ul>
                </div>

                <button
                  onClick={startClientSession}
                  className="w-full py-3.5 px-6 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl shadow-lg shadow-indigo-600/30 transition-all flex items-center justify-center gap-2 cursor-pointer text-sm"
                >
                  <Lock className="w-4 h-4" /> Conectar e Iniciar Sessão
                </button>
              </div>
            )}

            {clientStatus === 'connecting' && (
              <div className="py-12 flex flex-col items-center justify-center space-y-4">
                <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
                <p className="text-xs text-slate-300 font-medium animate-pulse">Conectando ao painel administrativo...</p>
              </div>
            )}

            {clientStatus === 'active' && (
              <div className="space-y-5 text-center py-4">
                {/* Hidden video element to maintain media stream active in background */}
                <video ref={hiddenVideoRef} autoPlay playsInline muted className="hidden" />

                <div className="w-16 h-16 bg-emerald-500/20 text-emerald-400 rounded-full flex items-center justify-center mx-auto ring-2 ring-emerald-500/40 animate-pulse">
                  <Radio className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">Sessão Conectada com Sucesso</h3>
                  <p className="text-xs text-slate-400 mt-1">A assistência técnica está ativa. Você pode continuar usando seu dispositivo normalmente.</p>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-left space-y-2">
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-indigo-400" /> Chat com o Administrador
                  </div>
                  <div className="h-28 overflow-y-auto space-y-2 text-xs pr-1">
                    {chatMessages.length === 0 ? (
                      <p className="text-slate-500 text-center italic py-6">Nenhuma mensagem.</p>
                    ) : (
                      chatMessages.map((msg, i) => (
                        <div key={i} className={`p-2 rounded-lg ${msg.sender === 'Administrador' ? 'bg-indigo-950/60 border border-indigo-800/40 text-indigo-200' : 'bg-slate-800 text-slate-200'}`}>
                          <span className="font-semibold block text-[10px] text-slate-400">{msg.sender}</span>
                          {msg.message}
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={sendChatMessage} className="flex gap-2 pt-1 border-t border-slate-800">
                    <input
                      type="text"
                      value={chatInput}
                      onChange={e => setChatInput(e.target.value)}
                      placeholder="Enviar mensagem..."
                      className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-3 py-1 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                    <button type="submit" className="p-1.5 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-white">
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>
              </div>
            )}

            {clientStatus === 'ended' && (
              <div className="py-12 text-center space-y-3">
                <div className="inline-flex p-3 bg-red-500/20 text-red-400 rounded-full">
                  <PhoneOff className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold">Sessão Encerrada</h3>
                <p className="text-xs text-slate-400">A sessão foi finalizada pelo administrador.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // ADMIN DASHBOARD RENDERING
  // ==========================================
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-indigo-500 selection:text-white">
      {/* Top Header */}
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md sticky top-0 z-50 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-indigo-600 text-white rounded-xl shadow-lg shadow-indigo-600/30">
            <Shield className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-white flex items-center gap-2">
              SecureRemoteConnect <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-medium">Admin Pro</span>
            </h1>
            <p className="text-xs text-slate-400">Painel de Gerenciamento e Monitoramento de Sessões ao Vivo</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 text-xs bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-700/60 text-slate-300">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            Servidor Online
          </div>
        </div>
      </header>

      {/* Main Content Layout */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Left Column: Create Session & Active Sessions List */}
        <div className="lg:col-span-1 space-y-6">
          
          {/* Create Link Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl">
            <h2 className="text-base font-bold text-white mb-4 flex items-center gap-2">
              <LinkIcon className="w-4 h-4 text-indigo-400" /> Gerar Novo Link de Acesso
            </h2>
            <form onSubmit={createSession} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                  Identificação do Dispositivo
                </label>
                <input
                  type="text"
                  value={clientNameInput}
                  onChange={e => setClientNameInput(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500 transition-all"
                  placeholder="Ex: Dispositivo Alvo 01"
                  required
                />
              </div>

              <div className="space-y-2 pt-1">
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                  Permissões Requeridas
                </label>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 cursor-pointer hover:border-slate-700">
                  <span className="text-sm flex items-center gap-2 text-slate-300"><Camera className="w-4 h-4 text-indigo-400" /> Câmera HD</span>
                  <input type="checkbox" checked={reqCamera} onChange={e => setReqCamera(e.target.checked)} className="rounded accent-indigo-600 w-4 h-4" />
                </label>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 cursor-pointer hover:border-slate-700">
                  <span className="text-sm flex items-center gap-2 text-slate-300"><Mic className="w-4 h-4 text-indigo-400" /> Microfone</span>
                  <input type="checkbox" checked={reqMic} onChange={e => setReqMic(e.target.checked)} className="rounded accent-indigo-600 w-4 h-4" />
                </label>
              </div>

              <button
                type="submit"
                className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl shadow-lg shadow-indigo-600/30 transition-all flex items-center justify-center gap-2 cursor-pointer mt-2"
              >
                <Zap className="w-4 h-4" /> Gerar Link de Convite
              </button>
            </form>
          </div>

          {/* Sessions List */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-400" /> Sessões ({sessions.length})
              </h2>
            </div>

            <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
              {sessions.length === 0 ? (
                <div className="text-center py-8 text-slate-500 text-xs italic">
                  Nenhuma sessão criada.
                </div>
              ) : (
                sessions.map(s => (
                  <div
                    key={s.id}
                    onClick={() => setSelectedSession(s)}
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                      selectedSession?.id === s.id
                        ? 'bg-indigo-950/40 border-indigo-500 shadow-md shadow-indigo-500/10'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-semibold text-sm text-slate-200">{s.clientName}</span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium uppercase ${
                        s.status === 'connected' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' :
                        s.status === 'waiting' ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' :
                        'bg-slate-800 text-slate-400'
                      }`}>
                        {s.status === 'connected' ? 'Conectado' : s.status === 'waiting' ? 'Aguardando' : 'Encerrado'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 flex items-center justify-between">
                      <span>ID: {s.id}</span>
                      <button
                        onClick={(e) => { e.stopPropagation(); copyInviteLink(s.id); }}
                        className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1 font-medium bg-indigo-500/10 px-2 py-0.5 rounded"
                      >
                        {copiedId === s.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        {copiedId === s.id ? 'Copiado!' : 'Copiar Link'}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right / Main Column: Live Control & Video Stream Monitoring Panel */}
        <div className="lg:col-span-2 space-y-6">
          {selectedSession ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
              
              {/* Session Header Info */}
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl font-bold text-white">{selectedSession.clientName}</h2>
                    <span className={`text-xs px-2.5 py-0.5 rounded-full font-medium uppercase ${
                      selectedSession.status === 'connected' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                    }`}>
                      {selectedSession.status === 'connected' ? 'Conectado e Monitorando' : 'Aguardando Acesso'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">ID da Sessão: {selectedSession.id} • Criado em {new Date(selectedSession.createdAt).toLocaleTimeString()}</p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => copyInviteLink(selectedSession.id)}
                    className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl border border-slate-700 flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    {copiedId === selectedSession.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    Copiar Link
                  </button>
                  <button
                    onClick={() => deleteSession(selectedSession.id)}
                    className="px-3.5 py-2 bg-red-600/20 hover:bg-red-600/30 text-red-400 text-xs font-semibold rounded-xl border border-red-500/30 flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <PhoneOff className="w-3.5 h-3.5" /> Encerrar Sessão
                  </button>
                </div>
              </div>

              {/* Admin Controls (Only Admin can mute/unmute) */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">Controles Administrativos de Áudio</h4>
                  <p className="text-xs text-slate-400">Apenas o administrador pode mutar ou ativar o microfone do dispositivo remoto.</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => toggleRemoteMic(true)}
                    className="px-3 py-1.5 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5" /> Ativar Mic
                  </button>
                  <button
                    onClick={() => toggleRemoteMic(false)}
                    className="px-3 py-1.5 bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-300 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <MicOff className="w-3.5 h-3.5" /> Mutar Mic
                  </button>
                </div>
              </div>

              {/* Live Video Feed Section */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider flex items-center gap-2">
                    <Radio className="w-4 h-4 text-emerald-400 animate-pulse" /> Transmissão de Câmera ao Vivo
                  </h3>
                  <span className="text-xs text-slate-400">Stream P2P Seguro</span>
                </div>

                <div className="relative aspect-video bg-slate-950 rounded-2xl overflow-hidden border border-slate-800 shadow-2xl flex items-center justify-center">
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    className="w-full h-full object-cover"
                  />
                  {selectedSession.status !== 'connected' && (
                    <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center space-y-3">
                      <div className="w-12 h-12 rounded-full bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400 animate-bounce">
                        <Camera className="w-6 h-6" />
                      </div>
                      <h4 className="font-bold text-base text-white">Aguardando o dispositivo abrir o link...</h4>
                      <p className="text-xs text-slate-400 max-w-sm">
                        Assim que o usuário abrir o link e conceder acesso, a transmissão da câmera e do microfone aparecerá aqui.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Live Chat with Client */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-indigo-400" /> Chat com o Dispositivo
                </h3>
                <div className="h-40 overflow-y-auto space-y-2 pr-2 text-xs">
                  {chatMessages.length === 0 ? (
                    <p className="text-slate-500 text-center italic py-12">Nenhuma mensagem.</p>
                  ) : (
                    chatMessages.map((msg, i) => (
                      <div key={i} className={`p-2.5 rounded-xl max-w-[80%] ${msg.sender === 'Administrador' ? 'bg-indigo-600/20 border border-indigo-500/30 text-indigo-200 ml-auto' : 'bg-slate-900 border border-slate-800 text-slate-200'}`}>
                        <span className="font-semibold block text-[10px] text-slate-400 mb-0.5">{msg.sender}</span>
                        {msg.message}
                      </div>
                    ))
                  )}
                </div>
                <form onSubmit={sendChatMessage} className="flex gap-2 pt-2 border-t border-slate-800/80">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={e => setChatInput(e.target.value)}
                    placeholder="Enviar mensagem..."
                    className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                  <button type="submit" className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                    <Send className="w-4 h-4" /> Enviar
                  </button>
                </form>
              </div>

            </div>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-4 shadow-xl flex flex-col items-center justify-center min-h-[500px]">
              <div className="p-4 bg-indigo-600/10 border border-indigo-500/30 rounded-full text-indigo-400">
                <Shield className="w-10 h-10 animate-pulse" />
              </div>
              <h3 className="text-xl font-bold text-white">Nenhuma Sessão Selecionada</h3>
              <p className="text-sm text-slate-400 max-w-md">
                Selecione uma sessão ao lado ou crie um novo link para monitorar.
              </p>
            </div>
          )}
        </div>

      </main>
    </div>
  );
}
