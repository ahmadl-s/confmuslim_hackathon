-- CrisisTriage AI schema. Safe to run more than once.
-- gen_random_uuid() is built into Postgres 13+, so no extension is needed.

create table if not exists cards (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  type             text check (type in ('Rescue','Supply Offer','Shelter','Medical')),  -- null only for a parse failure
  urgency          text check (urgency in ('Critical','High','Medium')),               -- null only for a parse failure
  location         text not null,
  people_count     integer,                      -- null means "unknown"
  needed_action    text not null,
  confidence       jsonb not null,               -- { type, urgency, location, peopleCount, neededAction }
  original_text    text not null,
  is_parse_failure boolean not null default false,
  status           text not null default 'open' check (status in ('open','claimed','resolved')),
  claimed_by       text,
  claimed_at       timestamptz,
  updated_at       timestamptz not null default now(),
  constraint type_urgency_required check (is_parse_failure or (type is not null and urgency is not null))
);

create index if not exists cards_board_idx on cards (status, created_at desc);

create table if not exists rate_limits (
  client_key   text not null,
  window_start timestamptz not null,
  count        integer not null,
  primary key (client_key, window_start)
);

-- Fixed-window counter in one statement, so concurrent requests cannot both slip under the limit.
create or replace function check_rate_limit(p_key text, p_limit int, p_window_seconds int)
returns boolean language plpgsql as $$
declare w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
        c int;
begin
  insert into rate_limits (client_key, window_start, count) values (p_key, w, 1)
  on conflict (client_key, window_start) do update set count = rate_limits.count + 1
  returning count into c;
  return c <= p_limit;
end $$;
