WITH balance AS (
  -- A bank that has nothing new sends the same balance with the same time again.
  SELECT a.account_id, a.currency, coalesce(l.balance, a.balance, 0)::DECIMAL(15,2) AS balance
  FROM accounts a
  LEFT JOIN (
    SELECT account_id, balance FROM sys_balance_snapshots
    QUALIFY row_number() OVER (PARTITION BY account_id ORDER BY snapshot_time DESC, created_at DESC) = 1
  ) l ON l.account_id = a.account_id
),
part AS (
  -- What each goal counts from each account. Accounts in another currency can't be added to it.
  SELECT g.id, b.account_id, b.balance,
    p.allocation_type = 'percentage' AS percentage, p.allocation_value::DECIMAL(15,4) AS share
  FROM (SELECT *, unnest(from_json(allocations, '[{"account_id":"VARCHAR","allocation_type":"VARCHAR","allocation_value":"DOUBLE"}]')) AS p FROM plugin_goals.goals) g
  JOIN balance b ON b.account_id = p.account_id
  WHERE g.currency IS NULL OR b.currency = g.currency OR (SELECT count(DISTINCT currency) FROM accounts) < 2
),
day AS (
  SELECT p.id, p.percentage, p.share, s.snapshot_time::DATE AS day, arg_max(s.balance, (s.snapshot_time, s.created_at))::DECIMAL(15,2) AS balance
  FROM part p JOIN sys_balance_snapshots s ON s.account_id = p.account_id
  GROUP BY p.id, p.account_id, p.percentage, p.share, s.snapshot_time::DATE
),
first_day AS (
  SELECT id, any_value(from_day) AS from_day, any_value(to_day) AS to_day,
    sum(CASE WHEN day = from_day THEN CASE WHEN percentage THEN balance * share * 0.01 ELSE least(share, balance) END END) AS saved
  FROM (SELECT *, min(day) OVER w AS from_day, max(day) OVER w AS to_day FROM day WINDOW w AS (PARTITION BY id))
  GROUP BY id
),
goal AS (
  SELECT g.*, linked,
    CASE WHEN linked THEN round(coalesce(c.saved, 0), 2) ELSE g.starting_balance END::DOUBLE AS saved,
    CASE WHEN linked THEN g.starting_balance::DOUBLE ELSE 0 END AS start
  FROM (SELECT *, coalesce(json_array_length(allocations), 0) > 0 AS linked FROM plugin_goals.goals) g
  LEFT JOIN (
    SELECT id, sum(CASE WHEN percentage THEN balance * share * 0.01 ELSE least(share, balance) END) AS saved
    FROM part GROUP BY id
  ) c ON c.id = g.id
),
pace AS (
  SELECT g.*, greatest(0, target_amount::DOUBLE - g.saved) AS remaining, target_date - $today::DATE AS days_left,
    -- What's really been saved a day. Without a history, it's since there's a goal.
    CASE WHEN to_day > from_day THEN (g.saved - f.saved) / (to_day - from_day)
      WHEN $today::DATE > created_at::DATE AND g.saved > start THEN (g.saved - start) / ($today::DATE - created_at::DATE) END AS a_day
  FROM goal g LEFT JOIN first_day f ON f.id = g.id
)
SELECT id, name, currency, round(saved, 2) AS saved, target_amount::DOUBLE AS target, round(remaining, 2) AS remaining,
  round(CASE WHEN target_amount::DOUBLE <= start THEN 100 ELSE least(100, greatest(0, (saved - start) / (target_amount::DOUBLE - start) * 100)) END, 2) AS percent,
  target_date, days_left,
  round(CASE WHEN days_left > 0 THEN remaining / greatest(1, days_left / 30) END, 2) AS needed_a_month,
  -- At the current pace. Nothing if it's not growing, or reached already.
  CASE WHEN remaining > 0 AND a_day > 0 AND remaining / a_day < 3000000 THEN $today::DATE + floor(remaining / a_day)::INTEGER END AS reached_on,
  remaining > 0 AND coalesce(a_day, 1) <= 0 AS not_growing,
  completed,
  -- What it counts. Without any, somebody keeps track of what's saved.
  (SELECT list(coalesce(nullif(a.nickname, ''), a.name) || ': ' || CASE WHEN p.percentage THEN p.share::DOUBLE || '%' ELSE 'up to ' || p.share::DOUBLE END ORDER BY a.name)
    FROM part p JOIN accounts a ON a.account_id = p.account_id WHERE p.id = pace.id) AS accounts
FROM pace
ORDER BY completed, created_at DESC
