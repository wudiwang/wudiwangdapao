import { createClient } from '@supabase/supabase-js';

function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

export async function savePrototype({ request, agentOutputs, finalHtml, insights }) {
  const supabase = getSupabase();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from('prototypes')
    .insert({ user_request: request, agent_outputs: agentOutputs, final_html: finalHtml, key_insights: insights })
    .select('id')
    .single();

  if (error) { console.error('save prototype error:', error); return null; }

  if (insights?.length) {
    await supabase.from('knowledge').insert(
      insights.map(content => ({ content, source_prototype_id: data.id }))
    );
  }

  return data.id;
}

export async function getRelevantMemory(request) {
  const supabase = getSupabase();
  if (!supabase) return [];

  // 拉取最近 10 条知识沉淀，作为 agent 上下文
  const { data } = await supabase
    .from('knowledge')
    .select('content, created_at')
    .order('created_at', { ascending: false })
    .limit(10);

  return data?.map(d => d.content) ?? [];
}

export async function listPrototypes() {
  const supabase = getSupabase();
  if (!supabase) return [];

  const { data } = await supabase
    .from('prototypes')
    .select('id, created_at, user_request, key_insights')
    .order('created_at', { ascending: false })
    .limit(20);

  return data ?? [];
}
