import express from 'express';
import cors from 'cors';

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.BRIDGE_SECRET || '';

app.use(cors());
app.use(express.json());

// 存储待处理的指令队列
let commandQueue = [];
// 存储中继状态
let bridgeStatus = { connected: false, lastSeen: null };

// 中继轮询接口 - bridge.py 调用
app.get('/toy-next', (req, res) => {
  const secret = req.query.secret || req.headers['x-bridge-secret'];
  
  if (SECRET && secret !== SECRET) {
    return res.status(403).json({ error: 'Invalid secret' });
  }

  bridgeStatus.connected = true;
  bridgeStatus.lastSeen = new Date();

  if (commandQueue.length > 0) {
    const cmd = commandQueue.shift();
    res.json(cmd);
  } else {
    res.json({ type: 'noop' });
  }
});

// 控制端发送指令接口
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

// 状态查询接口
app.get('/status', (req, res) => {
  res.json({
    bridge: bridgeStatus,
    queueLength: commandQueue.length
  });
});

// MCP 接口
app.all('/mcp', (req, res) => {
  res.json({
    tools: [
      {
        name: 'toy_set_speed',
        description: 'Set toy intensity (0-100%)',
        inputSchema: {
          type: 'object',
          properties: {
            speed: { type: 'number', minimum: 0, maximum: 1 }
          }
        }
      },
      {
        name: 'toy_stop',
        description: 'Stop toy immediately'
      },
      {
        name: 'toy_status',
        description: 'Check bridge connection status'
      }
    ]
  });
});

app.listen(PORT, () => {
  console.log(`🚀 Bridge server running on port ${PORT}`);
});
