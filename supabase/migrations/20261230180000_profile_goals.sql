alter table public.profiles
  add column if not exists desired_monthly_profit numeric(12,2) not null default 0
    check (desired_monthly_profit >= 0),
  add column if not exists average_profit_per_product numeric(12,2) not null default 0
    check (average_profit_per_product >= 0);

grant update (desired_monthly_profit, average_profit_per_product) on public.profiles to authenticated;
