import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer } from 'http';

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

const PORT = process.env.PORT || 3000;
const SECRET = process.env.BRIDGE_SECRET || '';

app.use(express.json());

let commandQueue = [];
let bridges = new Map();

// WebSocket连接处理
wss.on('connection', (ws) => {
  const bridgeId = Date.now().toString();
  bridges.set(bridgeId, { ws, lastSeen: Date.now() });
  
  console.log(`🔗 Bridge connected: ${bridgeId}`);

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString());
      
      if (msg.type === 'ping') {
        bridges.get(bridgeId).lastSeen = Date.now();
        ws.send(JSON.stringify({ type: 'pong' }));
      }
    } catch (e) {
      console.error('Message parse error:', e);
    }
  });

  ws.on('close', () => {
    bridges.delete(bridgeId);
    console.log(`❌ Bridge disconnected: ${bridgeId}`);
  });

  // 发送排队的指令
  const sendCommands = () => {
    if (commandQueue.length > 0 && ws.readyState === 1) {
      const cmd = commandQueue.shift();
      ws.send(JSON.stringify(cmd));
    }
  };

  const interval = setInterval(sendCommands, 300);
  
  ws.on('close', () => clearInterval(interval));
});

// HTTP轮询接口（兼容旧版bridge.py）
app.get('/toy-next', (req, res) => {
  const secret = req.query.secret || req.headers['x-bridge-secret'];
  
  if (SECRET && secret !== SECRET) {
    return res.status(403).json({ error: 'Invalid secret' });
  }

  if (commandQueue.length > 0) {
    res.json(commandQueue.shift());
  } else {
    res.json({ type: 'noop' });
  }
});

// 控制指令接口
app.post('/toy-control', (req, res) => {
  const secret = req.body.secret || req.headers['x-bridge-secret'];
  
  if (SECRET && secret !== SECRET) {
    return res.status(403).json({ error: 'Invalid secret' });
  }

  const command = req.body;
  delete command.secret;
  
  commandQueue.push(command);
  res.json({ success: true, queued: commandQueue.length });
});

// 状态查询
app.get('/status', (req, res) => {
  res.json({
    bridges: bridges.size,
    queueLength: commandQueue.length,
    uptime: process.uptime()
  });
});

// MCP接口
app.all('/mcp', (req, res) => {
  res.json({
    tools: [
      { name: 'toy_set_speed', description: 'Set toy intensity' },
      { name: 'toy_stop', description: 'Stop toy' },
      { name: 'toy_status', description: 'Check status' }
    ]
  });
});

server.listen(PORT, () => {
  console.log(`🚀 Bridge server running on port ${PORT}`);
});
