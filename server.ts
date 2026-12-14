import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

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

const sessions = new Map<string, Session>();

async function startServer() {
  const app = express();
  const server = createServer(app);
  const io = new Server(server, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST']
    }
  });

  app.use(express.json());

  // API Routes for Sessions
  app.post('/api/sessions', (req, res) => {
    const { clientName = 'Convidado', permissions } = req.body;
    const id = Math.random().toString(36).substring(2, 9);
    const session: Session = {
      id,
      clientName,
      deviceInfo: req.headers['user-agent'] || 'Dispositivo Desconhecido',
      status: 'waiting',
      createdAt: new Date().toISOString(),
      permissions: permissions || { camera: true, microphone: true, screen: false, location: false },
      ipAddress: (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1'
    };
    sessions.set(id, session);
    res.json(session);
  });

  app.get('/api/sessions', (req, res) => {
    res.json(Array.from(sessions.values()));
  });

  app.get('/api/sessions/:id', (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      return res.status(404).json({ error: 'Sessão não encontrada' });
    }
    res.json(session);
  });

  app.delete('/api/sessions/:id', (req, res) => {
    const { id } = req.params;
    sessions.delete(id);
    io.to(id).emit('session-ended');
    res.json({ success: true });
  });

  // Socket.io Signaling & Room Management
  io.on('connection', (socket) => {
    console.log('Cliente conectado:', socket.id);

    socket.on('join-session', ({ sessionId, role, clientInfo }) => {
      socket.join(sessionId);
      console.log(`Socket ${socket.id} entrou na sessão ${sessionId} como ${role}`);

      const session = sessions.get(sessionId);
      if (session) {
        if (role === 'client') {
          session.status = 'connected';
          if (clientInfo?.battery) session.battery = clientInfo.battery;
          if (clientInfo?.deviceInfo) session.deviceInfo = clientInfo.deviceInfo;
          sessions.set(sessionId, session);
          io.to(sessionId).emit('session-updated', session);
        }
      }

      socket.to(sessionId).emit('peer-joined', { socketId: socket.id, role });
    });

    // WebRTC Signaling
    socket.on('offer', ({ target, offer, sessionId }) => {
      io.to(target).emit('offer', { offer, sender: socket.id });
    });

    socket.on('answer', ({ target, answer, sessionId }) => {
      io.to(target).emit('answer', { answer, sender: socket.id });
    });

    socket.on('ice-candidate', ({ target, candidate, sessionId }) => {
      io.to(target).emit('ice-candidate', { candidate, sender: socket.id });
    });

    // Chat and Commands
    socket.on('chat-message', ({ sessionId, message, sender }) => {
      io.to(sessionId).emit('chat-message', { message, sender, timestamp: new Date().toISOString() });
    });

    socket.on('admin-command', ({ sessionId, command, value }) => {
      console.log(`Comando admin para ${sessionId}: ${command} = ${value}`);
      io.to(sessionId).emit('admin-command', { command, value });
    });

    socket.on('disconnect', () => {
      console.log('Cliente desconectado:', socket.id);
    });
  });

  // Vite middleware in development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => {
    console.log(`Servidor rodando em http://localhost:${PORT}`);
  });
}

startServer();
