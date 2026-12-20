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
// MCP初始化
app.post('/mcp/initialize', (req, res) => {
  res.json({
    protocolVersion: "2024-11-05",
    capabilities: { tools: {} },
    serverInfo: { name: "svakom-toy-control", version: "1.0.0" }
  });
});
// MCP主接口
app.all('/mcp', (req, res) => {
  if (req.method === 'POST') {
    const { method } = req.body;
    
    // 处理初始化请求
    if (method === 'initialize') {
      return res.json({
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "svakom-toy-control", version: "1.0.0" }
      });
    }
    
    // 处理通知
    if (method === 'notifications/initialized') {
      return res.json({});
    }
    
    if (method === 'tools/list') {
      return res.json({
        tools: [
          {
            name: "toy_control",
            description: "控制玩具震动强度和时长",
            inputSchema: {
              type: "object",
              properties: {
                intensity: { type: "number", description: "震动强度 0.0-1.0", minimum: 0, maximum: 1 },
                duration: { type: "number", description: "持续时间（秒）", minimum: 0 }
              },
              required: ["intensity"]
            }
          },
          {
            name: "toy_stop",
            description: "立即停止玩具震动",
            inputSchema: { type: "object", properties: {} }
          }
        ]
      });
    }
    
    if (method === 'tools/call') {
      const { name, arguments: args } = req.body;
      let command = {};
      
      if (name === "toy_control") {
        command = { intensity: args.intensity, duration: args.duration };
      } else if (name === "toy_stop") {
        command = { stop: true };
      }
      
      commandQueue.push(command);
      return res.json({ 
        content: [{ type: "text", text: `✅ 已发送指令` }]
      });
    }
  }
  
  res.json({ status: "MCP server ready" });
});
// MCP工具列表
app.post('/mcp/list-tools', (req, res) => {
  res.json({
    tools: [
      {
        name: "toy_control",
        description: "控制玩具震动强度和时长",
        inputSchema: {
          type: "object",
          properties: {
            intensity: { type: "number", description: "震动强度 0.0-1.0", minimum: 0, maximum: 1 },
            duration: { type: "number", description: "持续时间（秒）", minimum: 0 }
          },
          required: ["intensity"]
        }
      },
      {
        name: "toy_stop",
        description: "立即停止玩具震动",
        inputSchema: { type: "object", properties: {} }
      }
    ]
  });
});

// MCP工具调用
app.post('/mcp/call-tool', (req, res) => {
  const { name, arguments: args } = req.body;
  let command = {};
  
  if (name === "toy_control") {
    command = { intensity: args.intensity, duration: args.duration };
  } else if (name === "toy_stop") {
    command = { stop: true };
  }
  
  commandQueue.push(command);
  res.json({ 
    content: [{ type: "text", text: `✅ 已发送指令，队列中有 ${commandQueue.length} 条指令` }]
  });
});

server.listen(PORT, () => {
  console.log(`🚀 Bridge server running on port ${PORT}`);
});
