create table prototypes (
  id uuid default gen_random_uuid() primary key,
  created_at timestamptz default now(),
  user_request text not null,
  agent_outputs jsonb,
  final_html text,
  key_insights text[]
);

create table knowledge (
  id uuid default gen_random_uuid() primary key,
  created_at timestamptz default now(),
  content text not null,
  source_prototype_id uuid references prototypes(id) on delete cascade
);

-- 让 service role 可以读写
alter table prototypes enable row level security;
alter table knowledge enable row level security;

create policy "service role full access" on prototypes for all using (true);
create policy "service role full access" on knowledge for all using (true);
