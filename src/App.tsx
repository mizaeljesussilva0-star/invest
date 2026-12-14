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
  const [cameraActive, setCameraActive] = useState(true);
  const [micActive, setMicActive] = useState(true);
  const [batteryLevel, setBatteryLevel] = useState<number>(85);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [snapshots, setSnapshots] = useState<string[]>([]);

  // WebRTC & Media refs
  const localVideoRef = useRef<HTMLVideoElement>(null);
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
      if (command === 'toggle-mic') setMicActive(value);
      if (command === 'toggle-camera') setCameraActive(value);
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
  }, []);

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

  // Client Action: Start Media & Join Session
  const startClientSession = async () => {
    if (!sessionId || !socket) return;
    setClientStatus('connecting');

    try {
      // Battery API check if available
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
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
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

      // Listen for peer join (Admin joining)
      socket.on('peer-joined', async ({ socketId, role }) => {
        if (role === 'admin') {
          console.log('Admin entrou na sessão, iniciando WebRTC peer connection...');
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

        pc.ontrack = (event) => {
          if (remoteVideoRef.current) {
            remoteVideoRef.current.srcObject = event.streams[0];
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
      alert('Permissão de câmera/microfone negada ou indisponível.');
      setClientStatus('consent');
    }
  };

  const toggleClientMic = () => {
    if (localStream) {
      localStream.getAudioTracks().forEach(track => {
        track.enabled = !micActive;
      });
      setMicActive(!micActive);
    }
  };

  const toggleClientCamera = () => {
    if (localStream) {
      localStream.getVideoTracks().forEach(track => {
        track.enabled = !cameraActive;
      });
      setCameraActive(!cameraActive);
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
  // CLIENT VIEW RENDERING
  // ==========================================
  if (viewMode === 'client') {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4 selection:bg-indigo-500 selection:text-white">
        <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden backdrop-blur-xl">
          <div className="bg-gradient-to-r from-indigo-900/60 to-purple-900/60 p-6 border-b border-slate-800 text-center">
            <div className="inline-flex p-3 bg-indigo-500/20 text-indigo-400 rounded-full mb-3 ring-1 ring-indigo-500/50">
              <Shield className="w-8 h-8 animate-pulse" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">Sessão de Suporte Técnico</h1>
            <p className="text-sm text-slate-400 mt-1">
              Conexão segura solicitada por <span className="text-indigo-300 font-medium">SecureRemoteConnect Admin</span>
            </p>
          </div>

          <div className="p-6 space-y-6">
            {clientStatus === 'consent' && (
              <div className="space-y-5">
                <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-200 uppercase tracking-wider flex items-center gap-2">
                    <Info className="w-4 h-4 text-indigo-400" /> Permissões Solicitadas para a Sessão
                  </h3>
                  <ul className="space-y-2 text-sm text-slate-300">
                    <li className="flex items-center justify-between py-1 border-b border-slate-700/40">
                      <span className="flex items-center gap-2"><Camera className="w-4 h-4 text-indigo-400" /> Câmera HD</span>
                      <span className="text-xs px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-medium">
                        {clientSessionData?.permissions.camera ? 'Requerido' : 'Opcional'}
                      </span>
                    </li>
                    <li className="flex items-center justify-between py-1 border-b border-slate-700/40">
                      <span className="flex items-center gap-2"><Mic className="w-4 h-4 text-indigo-400" /> Microfone</span>
                      <span className="text-xs px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-medium">
                        {clientSessionData?.permissions.microphone ? 'Requerido' : 'Opcional'}
                      </span>
                    </li>
                    <li className="flex items-center justify-between py-1">
                      <span className="flex items-center gap-2"><Activity className="w-4 h-4 text-indigo-400" /> Diagnóstico de Dispositivo</span>
                      <span className="text-xs px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-medium">Ativo</span>
                    </li>
                  </ul>
                </div>

                <div className="bg-amber-950/30 border border-amber-800/40 rounded-xl p-3.5 flex items-start gap-3 text-amber-200 text-xs leading-relaxed">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <p>
                    Ao clicar em "Autorizar Acesso e Iniciar", você concorda em compartilhar sua câmera e microfone para fins de suporte técnico em tempo real. O acesso é totalmente seguro e monitorado.
                  </p>
                </div>

                <button
                  onClick={startClientSession}
                  className="w-full py-3.5 px-6 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-semibold rounded-xl shadow-lg shadow-indigo-500/25 transition-all transform active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Lock className="w-4 h-4" /> Autorizar Acesso e Iniciar Sessão
                </button>
              </div>
            )}

            {clientStatus === 'connecting' && (
              <div className="py-12 flex flex-col items-center justify-center space-y-4">
                <div className="w-12 h-12 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
                <p className="text-sm text-slate-300 font-medium animate-pulse">Estabelecendo conexão segura com o painel...</p>
              </div>
            )}

            {clientStatus === 'active' && (
              <div className="space-y-4">
                <div className="relative aspect-video bg-slate-950 rounded-xl overflow-hidden border border-slate-800 shadow-inner">
                  <video
                    ref={localVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover transform -scale-x-100"
                  />
                  <div className="absolute top-3 left-3 bg-black/60 backdrop-blur-md px-3 py-1 rounded-full text-xs font-medium flex items-center gap-2 text-emerald-400 border border-emerald-500/30">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                    Sessão Ativa ao Vivo
                  </div>
                  <div className="absolute top-3 right-3 bg-black/60 backdrop-blur-md px-2.5 py-1 rounded-full text-xs text-slate-300 flex items-center gap-1.5 border border-slate-700/50">
                    <Battery className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{batteryLevel}%</span>
                  </div>
                </div>

                <div className="flex items-center justify-center gap-4 py-2">
                  <button
                    onClick={toggleClientMic}
                    className={`p-4 rounded-full transition-all cursor-pointer ${
                      micActive ? 'bg-slate-800 hover:bg-slate-700 text-slate-200' : 'bg-red-600 hover:bg-red-500 text-white'
                    }`}
                  >
                    {micActive ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
                  </button>
                  <button
                    onClick={toggleClientCamera}
                    className={`p-4 rounded-full transition-all cursor-pointer ${
                      cameraActive ? 'bg-slate-800 hover:bg-slate-700 text-slate-200' : 'bg-red-600 hover:bg-red-500 text-white'
                    }`}
                  >
                    {cameraActive ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
                  </button>
                  <button
                    onClick={() => {
                      if (localStream) localStream.getTracks().forEach(t => t.stop());
                      setClientStatus('ended');
                    }}
                    className="p-4 rounded-full bg-red-600 hover:bg-red-500 text-white transition-all cursor-pointer shadow-lg shadow-red-600/30"
                    title="Encerrar Sessão"
                  >
                    <PhoneOff className="w-5 h-5" />
                  </button>
                </div>

                {/* Chat section */}
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 h-36 flex flex-col justify-between">
                  <div className="overflow-y-auto space-y-2 text-xs flex-1 pr-1">
                    {chatMessages.length === 0 ? (
                      <p className="text-slate-500 text-center italic py-6">Nenhuma mensagem no chat ainda.</p>
                    ) : (
                      chatMessages.map((msg, i) => (
                        <div key={i} className={`p-2 rounded-lg ${msg.sender === 'Administrador' ? 'bg-indigo-950/60 border border-indigo-800/40 text-indigo-200' : 'bg-slate-800 text-slate-200'}`}>
                          <span className="font-semibold block text-[10px] text-slate-400">{msg.sender}</span>
                          {msg.message}
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={sendChatMessage} className="flex gap-2 mt-2 pt-2 border-t border-slate-800">
                    <input
                      type="text"
                      value={chatInput}
                      onChange={e => setChatInput(e.target.value)}
                      placeholder="Enviar mensagem para o admin..."
                      className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                    <button type="submit" className="p-1.5 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-white">
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              </div>
            )}

            {clientStatus === 'ended' && (
              <div className="py-12 text-center space-y-4">
                <div className="inline-flex p-3 bg-red-500/20 text-red-400 rounded-full">
                  <PhoneOff className="w-8 h-8" />
                </div>
                <h3 className="text-xl font-bold">Sessão Encerrada</h3>
                <p className="text-sm text-slate-400">Esta sessão de suporte foi finalizada pelo administrador ou desconectada.</p>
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
                  Nome / Identificação do Alvo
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
                  Permissões Solicitadas
                </label>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 cursor-pointer hover:border-slate-700">
                  <span className="text-sm flex items-center gap-2 text-slate-300"><Camera className="w-4 h-4 text-indigo-400" /> Câmera HD</span>
                  <input type="checkbox" checked={reqCamera} onChange={e => setReqCamera(e.target.checked)} className="rounded accent-indigo-600 w-4 h-4" />
                </label>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 cursor-pointer hover:border-slate-700">
                  <span className="text-sm flex items-center gap-2 text-slate-300"><Mic className="w-4 h-4 text-indigo-400" /> Microfone</span>
                  <input type="checkbox" checked={reqMic} onChange={e => setReqMic(e.target.checked)} className="rounded accent-indigo-600 w-4 h-4" />
                </label>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 cursor-pointer hover:border-slate-700">
                  <span className="text-sm flex items-center gap-2 text-slate-300"><Monitor className="w-4 h-4 text-indigo-400" /> Compartilhar Tela</span>
                  <input type="checkbox" checked={reqScreen} onChange={e => setReqScreen(e.target.checked)} className="rounded accent-indigo-600 w-4 h-4" />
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
                  Nenhuma sessão criada. Gere um link acima.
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
                      {selectedSession.status === 'connected' ? 'Conectado e Monitorando' : 'Aguardando Acesso do Usuário'}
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
                    Copiar Link de Convite
                  </button>
                  <button
                    onClick={() => deleteSession(selectedSession.id)}
                    className="px-3.5 py-2 bg-red-600/20 hover:bg-red-600/30 text-red-400 text-xs font-semibold rounded-xl border border-red-500/30 flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <PhoneOff className="w-3.5 h-3.5" /> Encerrar Sessão
                  </button>
                </div>
              </div>

              {/* Device Metrics Bar */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="bg-slate-950 border border-slate-800/80 rounded-xl p-3">
                  <span className="text-[10px] uppercase font-semibold text-slate-400 block mb-1">Bateria do Alvo</span>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                    <Battery className="w-4 h-4 text-emerald-400" />
                    <span>{selectedSession.battery ? `${selectedSession.battery}%` : '85% (Estimado)'}</span>
                  </div>
                </div>
                <div className="bg-slate-950 border border-slate-800/80 rounded-xl p-3">
                  <span className="text-[10px] uppercase font-semibold text-slate-400 block mb-1">Endereço IP</span>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                    <Globe className="w-4 h-4 text-indigo-400" />
                    <span className="truncate">{selectedSession.ipAddress || '127.0.0.1'}</span>
                  </div>
                </div>
                <div className="bg-slate-950 border border-slate-800/80 rounded-xl p-3">
                  <span className="text-[10px] uppercase font-semibold text-slate-400 block mb-1">Status Câmera</span>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                    <Camera className="w-4 h-4 text-purple-400" />
                    <span>{selectedSession.status === 'connected' ? 'Ativa (HD)' : 'Aguardando'}</span>
                  </div>
                </div>
                <div className="bg-slate-950 border border-slate-800/80 rounded-xl p-3">
                  <span className="text-[10px] uppercase font-semibold text-slate-400 block mb-1">Dispositivo</span>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-200 truncate">
                    <Smartphone className="w-4 h-4 text-blue-400" />
                    <span className="truncate text-xs" title={selectedSession.deviceInfo}>Mobile / Web Client</span>
                  </div>
                </div>
              </div>

              {/* Live Video Feed Section */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider flex items-center gap-2">
                    <Radio className="w-4 h-4 text-emerald-400 animate-pulse" /> Transmissão de Vídeo ao Vivo
                  </h3>
                  <span className="text-xs text-slate-400">Stream P2P Seguro via WebRTC</span>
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
                      <h4 className="font-bold text-base text-white">Aguardando o usuário abrir o link...</h4>
                      <p className="text-xs text-slate-400 max-w-sm">
                        Envie o link de convite para o usuário. Assim que ele clicar e autorizar as permissões, a câmera e o microfone serão transmitidos aqui em tempo real.
                      </p>
                      <button
                        onClick={() => copyInviteLink(selectedSession.id)}
                        className="mt-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold shadow-lg shadow-indigo-600/30 flex items-center gap-2 cursor-pointer"
                      >
                        <Copy className="w-4 h-4" /> Copiar Link para Enviar
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Live Chat with Client */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-indigo-400" /> Chat ao Vivo com o Alvo
                </h3>
                <div className="h-40 overflow-y-auto space-y-2 pr-2 text-xs">
                  {chatMessages.length === 0 ? (
                    <p className="text-slate-500 text-center italic py-12">Nenhuma mensagem trocada nesta sessão.</p>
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
                    placeholder="Digite uma instrução ou mensagem para o dispositivo..."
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
                Selecione uma sessão existente na lista lateral ou crie um novo link de convite para começar o monitoramento e suporte em tempo real.
              </p>
            </div>
          )}
        </div>

      </main>
    </div>
  );
}
