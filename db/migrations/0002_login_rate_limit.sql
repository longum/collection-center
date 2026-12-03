create table login_rate_limits (
  bucket text primary key,
  attempts integer not null,
  expires_at timestamptz not null
);
create index login_rate_limits_expiry_idx on login_rate_limits(expires_at);
