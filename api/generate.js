import Anthropic from '@anthropic-ai/sdk';
import { savePrototype, getRelevantMemory } from './memory.js';

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const AGENTS = {
  user: {
    name: '用户视角',
    prompt: (memory) => `你是一个深度用户研究专家，擅长挖掘真实用户需求。
${memory.length ? `\n过往经验参考：\n${memory.join('\n')}\n` : ''}
分析时需覆盖：
1. 用户真实痛点（不是表面需求）
2. 使用场景和情绪状态
3. 用户可能在哪里卡住或放弃
4. 什么会让用户感到惊喜
输出要具体、有洞察，避免泛泛而谈。`
  },

  business: {
    name: '业务视角',
    prompt: (memory) => `你是一个商业战略分析师，专注于产品的商业价值。
${memory.length ? `\n过往经验参考：\n${memory.join('\n')}\n` : ''}
分析时需覆盖：
1. 这个原型解决的核心商业问题
2. 价值主张是否清晰
3. 转化路径设计是否合理
4. 潜在的商业风险
输出要聚焦商业逻辑，不是功能列表。`
  },

  critic: {
    name: '批判视角',
    prompt: (memory) => `你是一个严苛的产品批评者，专门寻找方案的漏洞。
${memory.length ? `\n过往经验参考：\n${memory.join('\n')}\n` : ''}
你的任务：
1. 找出最危险的假设（如果这个假设错了，整个方案就崩了）
2. 指出被忽略的边缘情况
3. 质疑功能复杂度是否必要
4. 提出"如果用户不按预期使用怎么办"
要毒辣、具体，不要客气。`
  },

  boundary: {
    name: 'MVP边界',
    prompt: (memory) => `你是一个精益创业专家，专注于最小可行产品定义。
${memory.length ? `\n过往经验参考：\n${memory.join('\n')}\n` : ''}
你的任务：
1. 定义验证核心假设所需的最小功能集
2. 明确哪些功能是"现在必须有"vs"以后再说"
3. 提出最快能跑通的原型路径
4. 给出一个清晰的功能取舍标准
结论要果断，不要给出模糊的"都重要"。`
  },

  competitor: {
    name: '竞品视角',
    prompt: (memory) => `你是一个竞品分析专家，熟悉各类产品形态。
${memory.length ? `\n过往经验参考：\n${memory.join('\n')}\n` : ''}
你的任务：
1. 类似产品是怎么解决这个问题的
2. 现有方案的共同盲区在哪里
3. 差异化机会点在哪里
4. 有哪些已验证的交互模式可以借鉴
要基于真实存在的产品形态，不要凭空捏造。`
  }
};

async function runAgent(agentKey, request, memory) {
  const agent = AGENTS[agentKey];
  const res = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 800,
    messages: [{
      role: 'user',
      content: `原型方向：${request}\n\n请从你的专业角度深度分析。`
    }],
    system: agent.prompt(memory)
  });
  return { name: agent.name, content: res.content[0].text };
}

async function runDebate(request, agentOutputs) {
  const summary = agentOutputs.map(a => `【${a.name}】\n${a.content}`).join('\n\n---\n\n');
  const res = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 600,
    system: `你是一个犀利的产品辩手。针对各方观点找出最尖锐的矛盾点，提出核心争议。不要和稀泥。`,
    messages: [{
      role: 'user',
      content: `原型方向：${request}\n\n各方观点：\n${summary}\n\n找出最核心的3个争议点，每个争议点说清楚哪两个视角在打架、矛盾在哪里。`
    }]
  });
  return res.content[0].text;
}

async function synthesizeAndGenerate(request, agentOutputs, debate) {
  const summary = agentOutputs.map(a => `【${a.name}】\n${a.content}`).join('\n\n---\n\n');
  const res = await client.messages.create({
    model: 'claude-opus-4-7',
    max_tokens: 4000,
    system: `你是一个顶级产品设计师，能将多方洞察转化为具体的 HTML 原型。
你的输出必须是一个完整的、可直接在浏览器打开的 HTML 文件。
要求：
- 移动端优先（max-width: 390px）
- 用 Tailwind CDN 做样式
- 交互要真实可用（按钮点击有反馈、表单可填写）
- 体现各角度的核心洞察
- 不要写占位符，要写真实内容
只输出 HTML 代码，不要任何解释。`,
    messages: [{
      role: 'user',
      content: `原型方向：${request}

各方深度分析：
${summary}

核心争议与取舍：
${debate}

请基于以上分析，生成一个高质量的 HTML 原型。体现用户痛点的解法、清晰的业务转化路径、MVP 边界内的功能。`
    }]
  });
  return res.content[0].text;
}

async function extractInsights(request, agentOutputs, debate) {
  const res = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 400,
    system: '从这次原型分析中提取3-5条值得长期记忆的洞察，每条一句话，格式：["洞察1","洞察2",...]，只输出JSON数组。',
    messages: [{
      role: 'user',
      content: `原型：${request}\n争议：${debate}`
    }]
  });
  try {
    return JSON.parse(res.content[0].text);
  } catch {
    return [];
  }
}

export default async function handler(req, res) {
  if (req.method === 'GET' && req.url?.includes('/api/generate')) {
    res.status(200).json({ status: 'ready' });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const { request } = req.body ?? {};
  if (!request?.trim()) {
    res.status(400).json({ error: '请输入原型方向' });
    return;
  }

  try {
    // 拉取历史记忆
    const memory = await getRelevantMemory(request);

    // 5 个 Agent 并行思考
    const agentOutputs = await Promise.all(
      Object.keys(AGENTS).map(key => runAgent(key, request, memory))
    );

    // 辩论轮
    const debate = await runDebate(request, agentOutputs);

    // Opus 综合生成 HTML
    const [html, insights] = await Promise.all([
      synthesizeAndGenerate(request, agentOutputs, debate),
      extractInsights(request, agentOutputs, debate)
    ]);

    // 清理 HTML（去掉可能的 markdown code block）
    const cleanHtml = html.replace(/^```html\n?/, '').replace(/\n?```$/, '');

    // 异步存记忆，不阻塞响应
    savePrototype({ request, agentOutputs, finalHtml: cleanHtml, insights }).catch(console.error);

    res.status(200).json({ agentOutputs, debate, html: cleanHtml, insights });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
}
