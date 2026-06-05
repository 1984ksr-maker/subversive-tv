const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  maxHttpBufferSize: 5e7,
  pingTimeout: 60000,
  pingInterval: 25000
});

const PORT = process.env.PORT || 4444;

let channelInfo = {
  name: 'SUBVERSIVE TV',
  tagline: 'Underground television',
  isLive: false,
  mode: 'camera', // camera, screen, pip
  overlays: []
};

let viewerCount = 0;

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json({ limit: '10mb' }));

app.get('/studio', (req, res) => {
  res.sendFile(path.join(__dirname, 'studio.html'));
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', live: channelInfo.isLive, viewers: getViewerCount() });
});

app.get('/api/channel', (req, res) => {
  res.json({ ...channelInfo, viewers: getViewerCount() });
});

function getViewerCount() {
  const viewers = io.sockets.adapter.rooms.get('viewers');
  return viewers ? viewers.size : 0;
}

io.on('connection', (socket) => {
  console.log(`Connected: ${socket.id}`);

  // BROADCASTER
  socket.on('join-broadcaster', () => {
    socket.join('broadcaster');
    console.log('Broadcaster connected');
    socket.emit('viewer-count', getViewerCount());
  });

  // VIEWER
  socket.on('join-viewer', () => {
    socket.join('viewers');
    const count = getViewerCount();
    console.log(`Viewer joined. Total: ${count}`);
    io.to('broadcaster').emit('viewer-count', count);
    socket.emit('channel-info', channelInfo);
  });

  // Video stream (WebRTC signaling)
  socket.on('offer', (data) => {
    socket.to('viewers').emit('offer', data);
  });

  socket.on('answer', (data) => {
    socket.to('broadcaster').emit('answer', data);
  });

  socket.on('ice-candidate', (data) => {
    if (socket.rooms.has('broadcaster')) {
      socket.to('viewers').emit('ice-candidate', data);
    } else {
      socket.to('broadcaster').emit('ice-candidate', data);
    }
  });

  // Fallback: MediaRecorder chunks for wider compatibility
  socket.on('video-chunk', (data) => {
    socket.to('viewers').emit('video-chunk', data);
  });

  socket.on('go-live', (info) => {
    channelInfo.isLive = true;
    if (info) {
      channelInfo.name = info.name || channelInfo.name;
      channelInfo.tagline = info.tagline || channelInfo.tagline;
      channelInfo.mode = info.mode || 'camera';
    }
    io.to('viewers').emit('channel-live', channelInfo);
    console.log(`📺 LIVE: ${channelInfo.name} (${channelInfo.mode})`);
  });

  socket.on('go-offline', () => {
    channelInfo.isLive = false;
    io.to('viewers').emit('channel-offline');
    console.log('Channel went offline');
  });

  socket.on('overlay-update', (overlays) => {
    channelInfo.overlays = overlays;
    io.to('viewers').emit('overlay-update', overlays);
  });

  socket.on('update-channel', (info) => {
    channelInfo.name = info.name || channelInfo.name;
    channelInfo.tagline = info.tagline || channelInfo.tagline;
    io.to('viewers').emit('channel-info', channelInfo);
  });

  socket.on('switch-source', (mode) => {
    channelInfo.mode = mode;
    io.to('viewers').emit('source-switched', mode);
  });

  socket.on('disconnect', () => {
    if (socket.rooms.has('viewers')) {
      io.to('broadcaster').emit('viewer-count', getViewerCount());
    }
    if (socket.rooms.has('broadcaster')) {
      channelInfo.isLive = false;
      io.to('viewers').emit('channel-offline');
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n📺 Subversive TV running on port ${PORT}`);
  console.log(`👁️  Viewer: http://localhost:${PORT}`);
  console.log(`🎬 Studio: http://localhost:${PORT}/studio\n`);
});
